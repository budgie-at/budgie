import { beforeEach, vi } from 'bun:test';

import { DEFAULT_SETTINGS, SettingsRepository } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Cause from 'effect/Cause';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Layer from 'effect/Layer';
import * as Reactivity from 'effect/reactivity/Reactivity';

import { DatabaseIntegrityError } from '../src/@generic/drizzle/error/database-integrity.error';
import { DatabaseRekeyService } from '../src/@generic/drizzle/service/database-rekey.service';
import { RESTORE_SAFETY_FILES } from '../src/cloud-backup/constant/restore-safety-files.constant';
import { CloudRestoreService } from '../src/cloud-backup/service/cloud-restore.service';
import { CloudTransport } from '../src/cloud-backup/service/cloud-transport.service';
import { DatabaseImportService } from '../src/import/service/database-import.service';

import { resetStorage, storage } from './fixture/expo-file-system-fake';
import { inertDbLayer } from './fixture/inert-db-layer';

const operations = vi.hoisted(() => new Array<string>());
vi.mock('@lingui/core/macro', () => ({ msg: (message: unknown) => message, t: (parts: TemplateStringsArray) => parts.join('') }));
vi.mock('../src/@generic/drizzle/service/database-rekey.service', async () => {
    const Context = await import('effect/Context');

    return { DatabaseRekeyService: Context.Service<object>('test/RestoreRekey') };
});
vi.mock('../src/import/service/database-import.service', async () => {
    const Context = await import('effect/Context');

    return { DatabaseImportService: Context.Service<object>('test/RestoreImport') };
});
vi.mock('../src/cloud-backup/service/cloud-transport.service', async () => {
    const Context = await import('effect/Context');

    return { CloudTransport: Context.Service<object>('test/RestoreTransport') };
});
vi.mock('../src/@generic/drizzle/utils/read-database-key.util', () => import('./fixture/backup-file-fake'));
vi.mock('../src/@generic/utils/reload-app.util', () => import('./fixture/reload-app-fake'));
vi.mock('expo-file-system', () => import('./fixture/expo-file-system-fake'));

const safetyPath = `documents/SQLite/${RESTORE_SAFETY_FILES.copy}`;
const pendingPath = `documents/SQLite/${RESTORE_SAFETY_FILES.pending}`;

const restoreLayer = (outcome: string) =>
    Layer.effect(CloudRestoreService, CloudRestoreService.make).pipe(
        Layer.provide([
            Layer.mock(SettingsRepository)({ getSettings: () => Effect.succeed(DEFAULT_SETTINGS) }),
            Layer.mock(CloudTransport)({ downloadBackup: () => Effect.succeed({ fileUri: 'download', backupKey: 'key' }) }),
            Layer.mock(DatabaseRekeyService)({
                transcodeDatabaseFile: () => Effect.void,
                exportEncryptedCopy: path =>
                    Effect.sync(() => {
                        operations.push('safety-copy');
                        storage.files.set(path, 'current');
                    })
            }),
            Layer.mock(DatabaseImportService)({
                canOpenBackup: () => Effect.succeed(outcome !== 'unreadable'),
                importFromUri: (_uri, _key, beforeSwap = Effect.void) =>
                    Effect.gen(function* () {
                        operations.push('validate');
                        if (outcome === 'corrupt') {
                            return yield* DatabaseIntegrityError.make();
                        }
                        yield* beforeSwap;
                        operations.push('import');
                        if (outcome === 'defect' || outcome === 'interruption') {
                            const cause = outcome === 'defect' ? Cause.die('swap failed') : Cause.interrupt();

                            return yield* Effect.failCause(Cause.combine(Cause.fail(DatabaseIntegrityError.make()), cause));
                        }
                        if (outcome === 'swap-failed') {
                            return yield* DatabaseIntegrityError.make();
                        }
                    }).pipe(Effect.scoped)
            })
        ])
    );

describe('CloudRestoreService', () => {
    beforeEach(() => {
        resetStorage();
        operations.splice(0);
        storage.files.set('download', 'download');
        storage.files.set(safetyPath, 'previous');
    });

    it.effect.each(['unreadable', 'corrupt'])('preserves the previous safety copy when a backup is %s', outcome =>
        Effect.gen(function* () {
            const service = yield* CloudRestoreService;
            expect(yield* Effect.flip(service.restore(outcome))).toMatchObject({
                _tag: outcome === 'corrupt' ? 'DatabaseIntegrityError' : 'CloudBackupUnreadableError'
            });
            expect(operations).toEqual(outcome === 'corrupt' ? ['validate'] : []);
            expect(Object.fromEntries(storage.files)).toEqual({ [safetyPath]: 'previous' });
        }).pipe(Effect.provide([restoreLayer(outcome), inertDbLayer, Reactivity.layer]))
    );

    it.effect.each(['success', 'swap-failed', 'defect', 'interruption'])(
        'creates the safety copy between validation and import on %s',
        outcome =>
            Effect.gen(function* () {
                const service = yield* CloudRestoreService;
                const exit = yield* Effect.exit(service.restore(outcome));

                expect(Exit.isSuccess(exit)).toBe(outcome === 'success');
                expect(operations).toEqual(['validate', 'safety-copy', 'import']);
                expect(Object.fromEntries(storage.files)).toEqual(
                    outcome === 'swap-failed' ? {} : { [safetyPath]: 'current', [pendingPath]: '' }
                );
            }).pipe(Effect.provide([restoreLayer(outcome), inertDbLayer, Reactivity.layer]))
    );
});
