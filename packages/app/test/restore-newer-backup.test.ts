import { beforeEach, vi } from 'bun:test';

import { SettingsRepository } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Reactivity from 'effect/reactivity/Reactivity';

import latestMigration from '../drizzle/latest-migration.json';
import { DatabaseLifecycleService } from '../src/@generic/drizzle/service/database-lifecycle.service';
import { DatabaseRekeyService } from '../src/@generic/drizzle/service/database-rekey.service';
import { restoreDatabaseFromPickedBackup } from '../src/@generic/drizzle/utils/restore-database-from-picked-backup.util';
import { cloudSyncStateStoreLayer } from '../src/cloud-sync/layer/cloud-sync-state-store.layer';
import { DatabaseImportService } from '../src/import/service/database-import.service';

import { resetStorage, storage } from './fixture/expo-file-system-fake';
import { importDependenciesLayer } from './fixture/import-dependencies-layer';

const backup = vi.hoisted(() => ({ lastCreatedAt: 0 }));

vi.mock('@lingui/core/macro', () => ({ msg: (message: unknown) => message, t: (parts: TemplateStringsArray) => parts.join('') }));
vi.mock('../src/@generic/drizzle/service/database-lifecycle.service', async () => {
    const Context = await import('effect/Context');

    return { DatabaseLifecycleService: Context.Service<object>('test/NewerBackupLifecycle') };
});
vi.mock('../src/ai/service/ai-storage-replacement.service', async () => {
    const Context = await import('effect/Context');

    return { AiStorageReplacementService: Context.Service<object>('test/NewerBackupStorage') };
});
vi.mock('../src/ai/service/ai-embedding-status.service', async () => {
    const Context = await import('effect/Context');

    return { AiEmbeddingStatusService: Context.Service<object>('test/NewerBackupEmbedding') };
});
vi.mock('../src/auth/service/auth.service', async () => {
    const Context = await import('effect/Context');

    return { AuthService: Context.Service<object>('test/NewerBackupAuth') };
});
vi.mock('../src/@generic/drizzle/utils/resolve-backup-file.util', async () => {
    const Effect = await import('effect/Effect');

    return { resolveBackupFile: (uri: string) => Effect.succeed(uri) };
});
vi.mock('../src/@generic/drizzle/utils/open-sqlite-client.util', async () => {
    const { makeInertSqlClient } = await import('./fixture/inert-sql-client');

    return { openSqliteClient: () => makeInertSqlClient(() => [{ lastCreatedAt: backup.lastCreatedAt }]) };
});
vi.mock('../src/@generic/drizzle/utils/read-database-key.util', async () => {
    const Effect = await import('effect/Effect');

    return { readDatabaseKey: Effect.succeed(null) };
});
vi.mock('../src/@generic/utils/reload-app.util', () => import('./fixture/reload-app-fake'));
vi.mock('expo-document-picker', () => ({ getDocumentAsync: async () => ({ canceled: false, assets: [{ uri: 'backup' }] }) }));
vi.mock('expo-file-system', () => import('./fixture/expo-file-system-fake'));
vi.mock('expo-secure-store', () => import('./fixture/expo-secure-store-fake'));

const importLayer = Layer.effect(DatabaseImportService, DatabaseImportService.make).pipe(
    Layer.provide([Layer.mock(DatabaseLifecycleService)({}), importDependenciesLayer])
);

const rekeyLayer = Layer.effect(DatabaseRekeyService, DatabaseRekeyService.make).pipe(
    Layer.provide([Layer.mock(DatabaseLifecycleService)({}), Layer.mock(SettingsRepository)({}), importDependenciesLayer])
);

const newestCreatedAt = latestMigration.createdAt;

describe('restoring a backup from a newer app version', () => {
    beforeEach(() => {
        resetStorage();
        storage.files.set('documents/SQLite/budgie.db', 'database');
        storage.files.set('backup', 'backup');
    });

    it.effect('is accepted at the bundled version', () =>
        Effect.gen(function* () {
            backup.lastCreatedAt = newestCreatedAt;
            const service = yield* DatabaseImportService;

            expect(yield* service.canOpenBackup('backup', null)).toBe(true);
        }).pipe(Effect.provide([importLayer, Reactivity.layer]))
    );

    it.effect('is refused before a file or onboarding restore', () =>
        Effect.gen(function* () {
            backup.lastCreatedAt = newestCreatedAt + 1000;
            const service = yield* DatabaseImportService;
            const error = yield* Effect.flip(service.canOpenBackup('backup', null));

            expect(error).toMatchObject({ _tag: 'UnsupportedBackupError', isFromNewerVersion: true });
            expect(storage.files.get('documents/SQLite/budgie.db')).toBe('database');
        }).pipe(Effect.provide([importLayer, Reactivity.layer]))
    );

    it.effect('is refused before an iCloud backup is converted', () =>
        Effect.gen(function* () {
            backup.lastCreatedAt = newestCreatedAt + 1000;
            const service = yield* DatabaseRekeyService;
            const error = yield* Effect.flip(service.transcodeDatabaseFile('backup', 'key', 'target', { key: null, settings: {} }));

            expect(error).toMatchObject({ _tag: 'UnsupportedBackupError', isFromNewerVersion: true });
        }).pipe(Effect.provide([rekeyLayer, Reactivity.layer]))
    );

    it.effect('is refused by the recovery screen before the current database moves', () =>
        Effect.gen(function* () {
            backup.lastCreatedAt = newestCreatedAt + 1000;
            const error = yield* Effect.flip(restoreDatabaseFromPickedBackup());

            expect(error).toMatchObject({ _tag: 'UnsupportedBackupError', isFromNewerVersion: true });
            expect(storage.files.get('documents/SQLite/budgie.db')).toBe('database');
        }).pipe(Effect.provide([cloudSyncStateStoreLayer, Reactivity.layer]))
    );
});
