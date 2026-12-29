import { beforeEach, vi } from 'bun:test';

import { CloudSyncTransportError, ICloudErrorCode, ICloudAccountStatusEnum } from '@budgie/cloud-sync';
import { Db, DEFAULT_SETTINGS, SettingsRepository, SyncZoneRegistryRepository } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Layer from 'effect/Layer';
import * as TestClock from 'effect/testing/TestClock';

import { appAtomRegistry } from '../src/@generic/constant/app-atom-registry.constant';
import { PORTABLE_COPY_STATEMENTS } from '../src/@generic/drizzle/constant/portable-copy-statements.constant';
import { DatabaseRekeyService } from '../src/@generic/drizzle/service/database-rekey.service';
import { cloudBackupStatusAtom } from '../src/cloud-backup/constant/cloud-backup-status-atom.constant';
import { CloudBackupStatusEnum } from '../src/cloud-backup/enum/cloud-backup-status.enum';
import { CloudBackupService } from '../src/cloud-backup/service/cloud-backup.service';
import { CloudTransport } from '../src/cloud-backup/service/cloud-transport.service';
import { InstallIdService } from '../src/cloud-backup/service/install-id.service';

import { resetStorage, storage } from './fixture/expo-file-system-fake';
import { inertDbLayer } from './fixture/inert-db-layer';

const snapshot = { lastCloudBackupAt: DEFAULT_SETTINGS.lastCloudBackupAt, lastCloudBackupRowCount: -1 };

const behavior = vi.hoisted((): { retentionFails: boolean; backupEnabled: boolean; uploads: number; statements: readonly string[] } => ({
    retentionFails: false,
    backupEnabled: true,
    uploads: 0,
    statements: []
}));

vi.mock('@lingui/core/macro', () => ({ msg: (message: unknown) => message, t: (parts: TemplateStringsArray) => parts.join('') }));
vi.mock('expo-constants', () => ({ default: {} }));
vi.mock('react-native', () => ({ Platform: { OS: 'ios', constants: {} } }));
vi.mock('../src/@generic/drizzle/service/database-rekey.service', async () => {
    const Context = await import('effect/Context');

    return { DatabaseRekeyService: Context.Service<object>('test/BackupRekey') };
});
vi.mock('../src/cloud-backup/service/cloud-transport.service', async () => {
    const Context = await import('effect/Context');

    return { CloudTransport: Context.Service<object>('test/BackupTransport') };
});
vi.mock('../src/cloud-backup/service/install-id.service', async () => {
    const Context = await import('effect/Context');

    return { InstallIdService: Context.Service<object>('test/BackupInstallId') };
});
vi.mock('../src/@generic/drizzle/utils/read-last-migration-created-at.util', async () => {
    const Effect = await import('effect/Effect');

    return { readLastMigrationCreatedAt: () => Effect.succeed(0) };
});
vi.mock('expo-file-system', () => import('./fixture/expo-file-system-fake'));

const backupLayer = Layer.effect(CloudBackupService, CloudBackupService.make).pipe(
    Layer.provide([
        Layer.mock(SettingsRepository)({
            getSettings: () =>
                Effect.succeed({
                    ...DEFAULT_SETTINGS,
                    cloudBackupEnabled: behavior.backupEnabled,
                    lastCloudBackupAt: snapshot.lastCloudBackupAt,
                    lastCloudBackupRowCount: snapshot.lastCloudBackupRowCount
                }),
            update: input =>
                Effect.sync(() => {
                    Object.assign(snapshot, input);

                    return DEFAULT_SETTINGS;
                })
        }),
        Layer.mock(SyncZoneRegistryRepository)({ findByLabel: () => Effect.undefined }),
        Layer.mock(CloudTransport)({
            getAccountStatus: Effect.succeed({ status: ICloudAccountStatusEnum.AVAILABLE, userRecordName: 'owner' }),
            saveBackup: () =>
                Effect.sync(() => {
                    behavior.uploads += 1;

                    return 'saved';
                }),
            listBackups: Effect.suspend(() =>
                behavior.retentionFails
                    ? Effect.fail(CloudSyncTransportError.make({ code: ICloudErrorCode.NETWORK_UNAVAILABLE, message: 'retention failed' }))
                    : Effect.succeed([])
            )
        }),
        Layer.mock(DatabaseRekeyService)({
            generateKey: () => Effect.succeed('key'),
            exportEncryptedCopy: (path, _key, statements) =>
                Effect.sync(() => {
                    storage.files.set(path, 'backup');
                    behavior.statements = statements ?? [];
                })
        }),
        Layer.mock(InstallIdService)({ get: Effect.succeed('install') })
    ])
);

describe('cloud backup safety copy', () => {
    beforeEach(() => {
        resetStorage();
        behavior.uploads = 0;
        snapshot.lastCloudBackupAt = null;
        snapshot.lastCloudBackupRowCount = -1;
    });
    it.effect('backs up hard deletes and skips an unchanged fingerprint', () =>
        Effect.gen(function* () {
            yield* TestClock.setTime(10_000);
            const query = vi.spyOn(Db, 'unsafeRead').mockReturnValue(Effect.succeed([{ lastChangedAt: 1, rowCount: 10 }]));
            const service = yield* CloudBackupService;
            expect(yield* service.backup(0)).toBe(true);
            expect(snapshot.lastCloudBackupRowCount).toBe(10);
            expect(behavior.uploads).toBe(1);
            expect(behavior.statements).toEqual(PORTABLE_COPY_STATEMENTS);
            yield* TestClock.adjust('1 hour');
            query.mockReturnValue(Effect.succeed([{ lastChangedAt: 1, rowCount: 10 }]));
            expect(yield* service.backup(0)).toBe(false);
            expect(behavior.uploads).toBe(1);
            query.mockReturnValue(Effect.succeed([{ lastChangedAt: 1, rowCount: 9 }]));
            expect(yield* service.backup(0)).toBe(true);
            expect(snapshot.lastCloudBackupRowCount).toBe(9);
            expect(behavior.uploads).toBe(2);
        }).pipe(Effect.provide([backupLayer, inertDbLayer]))
    );
    it.effect('clears waiting status when there is nothing to upload', () =>
        Effect.gen(function* () {
            behavior.backupEnabled = false;
            appAtomRegistry.set(cloudBackupStatusAtom, CloudBackupStatusEnum.NETWORK_UNAVAILABLE);
            yield* Effect.gen(function* () {
                expect(yield* Effect.flatMap(CloudBackupService, service => service.backup(0))).toBe(false);
                expect(appAtomRegistry.get(cloudBackupStatusAtom)).toBe(CloudBackupStatusEnum.READY);
            }).pipe(
                Effect.ensuring(
                    Effect.sync(() => {
                        behavior.backupEnabled = true;
                    })
                )
            );
        }).pipe(Effect.provide([backupLayer, inertDbLayer]))
    );
    it.effect('keeps READY after a successful upload when retention fails', () =>
        Effect.gen(function* () {
            behavior.retentionFails = true;
            const query = vi.spyOn(Db, 'unsafeRead').mockReturnValue(Effect.succeed([{ lastChangedAt: 1, rowCount: 10 }]));
            yield* Effect.gen(function* () {
                expect(Exit.isFailure(yield* Effect.exit(Effect.flatMap(CloudBackupService, service => service.backup(0))))).toBe(true);
                expect(appAtomRegistry.get(cloudBackupStatusAtom)).toBe(CloudBackupStatusEnum.READY);
            }).pipe(
                Effect.ensuring(
                    Effect.sync(() => {
                        behavior.retentionFails = false;
                        query.mockRestore();
                    })
                )
            );
        }).pipe(Effect.provide([backupLayer, inertDbLayer]))
    );
    it.effect('keeps the pre-restore copy when a new backup completes successfully', () =>
        Effect.gen(function* () {
            storage.deleted.splice(0);
            const query = vi.spyOn(Db, 'unsafeRead').mockReturnValue(Effect.succeed([{ lastChangedAt: 1, rowCount: 10 }]));
            yield* Effect.gen(function* () {
                expect(yield* Effect.flatMap(CloudBackupService, service => service.backup(0))).toBe(true);
                expect(storage.deleted.length).toBeGreaterThan(0);
                expect(storage.deleted.every(path => path.startsWith('cache/cloud-backup-'))).toBe(true);
            }).pipe(Effect.ensuring(Effect.sync(() => void query.mockRestore())));
        }).pipe(Effect.provide([backupLayer, inertDbLayer]))
    );
});
