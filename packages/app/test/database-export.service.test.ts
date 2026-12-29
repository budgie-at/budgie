import { beforeEach, vi } from 'bun:test';

import { DEFAULT_SETTINGS, SettingsRepository } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Cause from 'effect/Cause';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Ref from 'effect/Ref';

import { PORTABLE_COPY_STATEMENTS } from '../src/@generic/drizzle/constant/portable-copy-statements.constant';
import { DatabaseRekeyService } from '../src/@generic/drizzle/service/database-rekey.service';
import { toastOnFailure } from '../src/@generic/utils/toast-on-failure.util';
import { DatabaseExportService } from '../src/export/service/database-export.service';

import { File as FakeFile, Directory as FakeDirectory, Paths } from './fixture/expo-file-system-fake';
import { inertDbLayer } from './fixture/inert-db-layer';

import type { SettingsEntityInterface } from '@budgie/contracts';
import type { Directory } from 'expo-file-system';
import type { SharingOptions } from 'expo-sharing';

const events = vi.hoisted(() => new Array<string>());
const native = vi.hoisted(() => ({
    picker: vi.fn<() => Promise<Pick<Directory, 'uri'>>>(),
    copy: vi.fn<(destination: string) => Promise<void>>(),
    zip: vi.fn<(paths: string[], destination: string) => Promise<string>>(),
    share: vi.fn<(uri: string, options?: SharingOptions) => Promise<void>>(),
    exportCopy: vi.fn<(path: string, key: string | null, statements?: readonly string[]) => Promise<void>>(),
    toast: vi.fn<(options: unknown) => void>()
}));

vi.mock('@lingui/core/macro', () => ({ msg: (message: unknown) => message, t: (parts: TemplateStringsArray) => parts.join('') }));
vi.mock('expo-file-system', () => import('./fixture/expo-file-system-fake'));
vi.mock('../src/@generic/drizzle/service/database-rekey.service', async () => {
    const Context = await import('effect/Context');

    return { DatabaseRekeyService: Context.Service<object>('test/ExportRekey') };
});
vi.mock('../src/@generic/drizzle/utils/read-database-key.util', async () => {
    const Effect = await import('effect/Effect');

    return { readDatabaseKey: Effect.succeed('current-key') };
});
vi.mock('react-native-zip-archive', () => ({ zip: native.zip }));
vi.mock('expo-sharing', () => ({ isAvailableAsync: () => Promise.resolve(true), shareAsync: native.share }));
vi.mock('react-native-toast-message', () => ({ default: { show: native.toast } }));

const makeExportLayer = (settingsRef: Ref.Ref<SettingsEntityInterface>) =>
    Layer.effect(DatabaseExportService, DatabaseExportService.make).pipe(
        Layer.provide([
            Layer.mock(SettingsRepository)({
                update: input =>
                    Effect.sync(() => void events.push(`settings:${Object.keys(input).join(',')}`)).pipe(
                        Effect.andThen(Ref.updateAndGet(settingsRef, settings => ({ ...settings, ...input })))
                    )
            }),
            Layer.mock(DatabaseRekeyService)({
                exportEncryptedCopy: (path, key, statements) => Effect.promise(() => native.exportCopy(path, key, statements))
            })
        ]),
        Layer.provideMerge(inertDbLayer)
    );

const saveBackup = Effect.flatMap(DatabaseExportService, service => service.saveBackup());

const previousSettings = { ...DEFAULT_SETTINGS, lastBackupAt: new Date('2025-01-01T00:00:00Z') };

const expectFailedBackup = Effect.fnUntraced(function* (failure: Error) {
    const settingsRef = yield* Ref.make<SettingsEntityInterface>(previousSettings);
    const cause = yield* saveBackup.pipe(
        toastOnFailure('Could not create a backup'),
        Effect.provide(makeExportLayer(settingsRef)),
        Effect.sandbox,
        Effect.flip
    );

    expect(Cause.squash(cause)).toBe(failure);
    expect(yield* Ref.get(settingsRef)).toBe(previousSettings);
    expect(native.toast).toHaveBeenCalledWith({ type: 'error', text1: 'Could not create a backup', text2: failure.message });
});

describe('DatabaseExportService', () => {
    beforeEach(() => {
        events.splice(0);
        Paths.document = 'file:///documents';
        Paths.cache.uri = 'file:///cache';
        vi.spyOn(FakeFile.prototype, 'copy').mockImplementation((destination: Pick<FakeFile, 'uri'>) => native.copy(destination.uri));
        vi.spyOn(FakeFile.prototype, 'delete').mockImplementation(() => {
            events.push('cleanup');
        });
        vi.spyOn(FakeFile.prototype, 'exists', 'get').mockReturnValue(true);
        FakeDirectory.pickDirectoryAsync.mockImplementation(native.picker);
        native.exportCopy.mockReset().mockImplementation(() => {
            events.push('snapshot');

            return Promise.resolve();
        });
        native.toast.mockClear();
        native.picker.mockReset().mockImplementation(() => {
            events.push('picker');

            return Promise.resolve({ uri: 'file:///chosen' });
        });
        native.copy.mockReset().mockImplementation(() => {
            events.push('saved');

            return Promise.resolve();
        });
        native.zip.mockReset().mockImplementation(() => {
            events.push('zip');

            return Promise.resolve('archive');
        });
        native.share.mockReset().mockResolvedValue(undefined);
    });

    it.effect.each(['file:///chosen', 'content://documents/tree/primary%3ABackups'])(
        'records the backup date only after copying the zip to %s',
        directoryUri =>
            Effect.gen(function* () {
                native.picker.mockResolvedValue({ uri: directoryUri });
                const settingsRef = yield* Ref.make<SettingsEntityInterface>(previousSettings);

                expect(yield* saveBackup.pipe(Effect.provide(makeExportLayer(settingsRef)))).toBe(true);
                expect(native.copy).toHaveBeenLastCalledWith(directoryUri);
                expect(events).toEqual(['snapshot', 'zip', 'cleanup', 'saved', 'cleanup', 'settings:lastBackupAt']);

                const settings = yield* Ref.get(settingsRef);

                expect(settings.lastBackupAt).toBeInstanceOf(Date);
                expect({ ...settings, lastBackupAt: previousSettings.lastBackupAt }).toEqual(previousSettings);
                expect(settings.lastBackupAt).not.toEqual(previousSettings.lastBackupAt);
                expect(native.share).not.toHaveBeenCalled();
            })
    );

    it.effect.each(['ERR_FILE_PICKING_CANCELLED', 'ERR_PICKER_CANCELLED'])(
        'returns cancellation without changing the previous date for %s',
        code =>
            Effect.gen(function* () {
                native.picker.mockRejectedValue(Object.assign(new Error('Picker cancelled'), { code }));
                const settingsRef = yield* Ref.make<SettingsEntityInterface>(previousSettings);

                expect(yield* saveBackup.pipe(Effect.provide(makeExportLayer(settingsRef)))).toBe(false);
                expect(yield* Ref.get(settingsRef)).toBe(previousSettings);
                expect(events).toEqual([]);
                expect(native.copy).not.toHaveBeenCalled();
                expect(native.share).not.toHaveBeenCalled();
            })
    );

    it.effect('shows the existing error toast without updating the date when the destination write fails', () =>
        Effect.gen(function* () {
            const failure = new Error('Destination write failed');
            native.copy.mockRejectedValue(failure);
            yield* expectFailedBackup(failure);
            expect(events.filter(event => event === 'cleanup')).toHaveLength(2);
            expect(native.share).not.toHaveBeenCalled();
        })
    );

    it.effect('propagates picker errors other than cancellation', () =>
        Effect.gen(function* () {
            const failure = new Error('Picker unavailable');
            native.picker.mockRejectedValue(failure);
            yield* expectFailedBackup(failure);
            expect(native.copy).not.toHaveBeenCalled();
        })
    );

    it.effect.each(['copy', 'zip'])('cleans cache files and preserves the backup date when archive %s fails', operation =>
        Effect.gen(function* () {
            const failure = new Error('Archive failed');
            native[operation === 'copy' ? 'exportCopy' : 'zip'].mockRejectedValue(failure);
            yield* expectFailedBackup(failure);
            expect(events.filter(event => event === 'cleanup')).toHaveLength(2);
        })
    );

    it.effect('exports with the current key and leaves out the iCloud sync state that a restore resets', () =>
        Effect.gen(function* () {
            const settingsRef = yield* Ref.make<SettingsEntityInterface>(previousSettings);

            yield* saveBackup.pipe(Effect.provide(makeExportLayer(settingsRef)));

            expect(native.exportCopy).toHaveBeenCalledWith(
                expect.stringMatching(/^\/cache\/budgie-backup-.*\.db$/u),
                'current-key',
                PORTABLE_COPY_STATEMENTS
            );
        })
    );

    it.effect('shares a copy without updating the previous backup date', () =>
        Effect.gen(function* () {
            const settingsRef = yield* Ref.make<SettingsEntityInterface>(previousSettings);

            yield* Effect.flatMap(DatabaseExportService, service => service.exportAndShare()).pipe(
                Effect.provide(makeExportLayer(settingsRef))
            );

            expect(native.share).toHaveBeenCalledWith(
                expect.stringContaining('budgie-backup-'),
                expect.objectContaining({ mimeType: 'application/zip' })
            );
            expect(native.picker).not.toHaveBeenCalled();
            expect(yield* Ref.get(settingsRef)).toBe(previousSettings);
        })
    );
});
