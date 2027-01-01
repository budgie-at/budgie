import { beforeEach, vi } from 'bun:test';
import { DatabaseSync } from 'node:sqlite';

import { CloudSyncStateStore } from '@budgie/cloud-sync';
import { SettingsRepository } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Layer from 'effect/Layer';
import * as Reactivity from 'effect/reactivity/Reactivity';

import latestMigration from '../drizzle/latest-migration.json';
import { DatabaseLifecycleService } from '../src/@generic/drizzle/service/database-lifecycle.service';
import { DatabaseRekeyService } from '../src/@generic/drizzle/service/database-rekey.service';
import { resolveBackupFile } from '../src/@generic/drizzle/utils/resolve-backup-file.util';
import { restoreDatabaseFromPickedBackup } from '../src/@generic/drizzle/utils/restore-database-from-picked-backup.util';
import { DatabaseImportService } from '../src/import/service/database-import.service';

import { resetStorage, storage } from './fixture/expo-file-system-fake';
import { secrets } from './fixture/expo-secure-store-fake';
import { importDependenciesLayer } from './fixture/import-dependencies-layer';
import { inertDbLayer } from './fixture/inert-db-layer';

const backup = vi.hoisted(() => ({
    lastCreatedAt: 0,
    quickCheck: vi.fn<(sql: string) => readonly unknown[]>(),
    databasePath: 'folder/backup.db',
    relatedPath: '',
    sidecarSize: 1,
    unzip: vi.fn(() => Promise.resolve())
}));

vi.mock('@effect/sql-sqlite-react-native/SqliteClient', async () => ({ withAsyncQuery: (await import('effect/Function')).identity }));

vi.mock('../src/@generic/drizzle/service/database-lifecycle.service', async () =>
    (await import('./fixture/fake-service')).fakeService('DatabaseLifecycleService')
);
vi.mock('../src/@generic/drizzle/utils/open-sqlite-client.util', async () => {
    const { makeInertSqlClient } = await import('./fixture/inert-sql-client');
    const { storage: files } = await import('./fixture/expo-file-system-fake');

    return {
        openSqliteClient: (filename: string) =>
            makeInertSqlClient(sql => {
                if (sql === 'PRAGMA journal_mode = DELETE') {
                    files.checkpoint(`documents/SQLite/${filename}`);
                }

                return sql.startsWith('PRAGMA quick_check') ? backup.quickCheck(sql) : [{ lastCreatedAt: backup.lastCreatedAt }];
            })
    };
});
vi.mock('../src/@generic/drizzle/utils/read-database-key.util', () => import('./fixture/backup-file-fake'));
vi.mock('react-native-zip-archive', () => ({
    listContents: () => Promise.resolve([{ path: backup.databasePath }, { path: backup.relatedPath, size: backup.sidecarSize }]),
    unzip: backup.unzip
}));
vi.mock('../src/@generic/utils/reload-app.util', () => import('./fixture/reload-app-fake'));
vi.mock('../src/ai/service/ai-embedding-status.service', async () =>
    (await import('./fixture/fake-service')).fakeService('AiEmbeddingStatusService')
);
vi.mock('../src/ai/service/ai-storage-replacement.service', async () =>
    (await import('./fixture/fake-service')).fakeService('AiStorageReplacementService')
);
vi.mock('../src/auth/service/auth.service', async () => (await import('./fixture/fake-service')).fakeService('AuthService'));
vi.mock('@lingui/core/macro', () => ({ msg: (message: unknown) => message, t: (parts: TemplateStringsArray) => parts.join('') }));
vi.mock('expo-document-picker', () => ({ getDocumentAsync: async () => ({ canceled: false, assets: [{ uri: 'backup' }] }) }));
vi.mock('expo-file-system', async () => {
    const fake = await import('./fixture/expo-file-system-fake');
    const { emptyFn, isNotEmptyString } = await import('@rnw-community/shared');

    return {
        ...fake,
        FileMode: { ReadOnly: 'read' },
        File: class extends fake.File {
            get size() {
                return this.textSync().length;
            }

            open() {
                return {
                    readBytes: () => Promise.resolve(isNotEmptyString(backup.relatedPath) ? [0x50, 0x4b, 0x03, 0x04] : []),
                    close: emptyFn
                };
            }
        }
    };
});
vi.mock('expo-secure-store', () => import('./fixture/expo-secure-store-fake'));

const importLayer = Layer.effect(DatabaseImportService, DatabaseImportService.make).pipe(
    Layer.provide([Layer.mock(DatabaseLifecycleService)({ run: (_operation, effect) => effect }), importDependenciesLayer])
);

const rekeyLayer = Layer.effect(DatabaseRekeyService, DatabaseRekeyService.make).pipe(
    Layer.provide([Layer.mock(DatabaseLifecycleService)({}), Layer.mock(SettingsRepository)({}), importDependenciesLayer])
);

const newestCreatedAt = latestMigration.createdAt;

describe('restore candidate validation', () => {
    beforeEach(() => {
        resetStorage();
        secrets.clear();
        backup.databasePath = 'folder/backup.db';
        backup.relatedPath = '';
        backup.sidecarSize = 1;
        backup.unzip.mockClear();
        backup.lastCreatedAt = newestCreatedAt;
        backup.quickCheck.mockReset();
        storage.files.set('documents/SQLite/budgie.db', 'database');
        storage.files.set('backup', 'backup');
    });

    it.effect('is accepted at the bundled version with an empty rollback journal', () =>
        Effect.gen(function* () {
            storage.files.set('backup-journal', '');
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

    it.effect('checks the staged version again after a successful PIN probe', () =>
        Effect.gen(function* () {
            const service = yield* DatabaseImportService;
            expect(yield* service.canOpenBackup('backup', null)).toBe(true);
            backup.lastCreatedAt += 1000;

            expect(yield* Effect.flip(service.importFromUri('backup', null))).toMatchObject({
                _tag: 'UnsupportedBackupError',
                isFromNewerVersion: true
            });
            expect(storage.events).toEqual([]);
            expect(storage.files.get('documents/SQLite/budgie.db')).toBe('database');
        }).pipe(Effect.provide([importLayer, inertDbLayer, Reactivity.layer]))
    );

    it.effect.each(['-wal', '-journal'])('extracts the database from a ZIP with an empty %s file', suffix =>
        Effect.gen(function* () {
            backup.relatedPath = `folder/backup.db${suffix}`;
            backup.sidecarSize = 0;
            yield* resolveBackupFile('backup');

            expect(backup.unzip).toHaveBeenCalledWith('backup', 'cache/backup-extract-0', ['folder/backup.db']);
        }).pipe(Effect.scoped)
    );

    it.effect('keeps the original ZIP selector when the database path has redundant separators', () =>
        Effect.gen(function* () {
            backup.databasePath = './folder//.\\backup.db';
            backup.relatedPath = '__MACOSX/._backup.db';

            expect(yield* resolveBackupFile('backup')).toBe('cache/backup-extract-0/folder/backup.db');
            expect(backup.unzip).toHaveBeenCalledWith('backup', 'cache/backup-extract-0', [backup.databasePath]);
        }).pipe(Effect.scoped)
    );

    it.effect.each([
        'folder/backup.db-wal',
        'folder/backup.db-journal',
        './folder/backup.db-wal',
        'folder//backup.db-journal',
        'folder\\backup.db-wal',
        'folder/./backup.db-journal'
    ])('refuses a ZIP that would extract a database without %s', path =>
        Effect.gen(function* () {
            backup.relatedPath = path;
            const service = yield* DatabaseImportService;

            expect(yield* Effect.flip(service.canOpenBackup('backup', null))).toMatchObject({ _tag: 'DatabaseIntegrityError' });
            expect(backup.unzip).not.toHaveBeenCalled();
            expect(Object.fromEntries(storage.files)).toEqual({ 'documents/SQLite/budgie.db': 'database', backup: 'backup' });
        }).pipe(Effect.provide([importLayer, Reactivity.layer]))
    );

    it.effect.each([
        'folder/backup.db',
        './folder//backup.db',
        'folder\\backup.db\\child',
        'other.db',
        'folder/../folder/backup.db-wal',
        '..\\folder\\backup.db-journal',
        '/folder/backup.db-wal',
        'C:\\folder\\backup.db-journal'
    ])('rejects unsafe or ambiguous archive entry %s before extraction', path =>
        Effect.gen(function* () {
            backup.relatedPath = path;

            expect(yield* Effect.flip(resolveBackupFile('backup'))).toMatchObject({ _tag: 'DatabaseIntegrityError' });
            expect(backup.unzip).not.toHaveBeenCalled();
        }).pipe(Effect.scoped)
    );

    it.effect('refuses a raw backup with a nonempty rollback journal before staging', () =>
        Effect.gen(function* () {
            storage.files.set('backup-journal', 'rollback');
            const service = yield* DatabaseImportService;

            expect(yield* Effect.flip(service.canOpenBackup('backup', null))).toMatchObject({ _tag: 'DatabaseIntegrityError' });
            expect(storage.files.get('backup-journal')).toBe('rollback');
            expect(storage.deleted).toEqual([]);
        }).pipe(Effect.provide([importLayer, Reactivity.layer]))
    );

    it.effect.each([false, true])('checks the recovery probe before replacing the live file, invalid constraint %s', invalid =>
        Effect.gen(function* () {
            const sqlite = yield* Effect.acquireRelease(
                Effect.sync(() => new DatabaseSync(':memory:')),
                database =>
                    Effect.sync(() => {
                        database.close();
                    })
            );
            sqlite.exec('CREATE TABLE sample (amount INTEGER CHECK (amount > 0))');
            if (invalid) {
                sqlite.exec('PRAGMA ignore_check_constraints = ON; INSERT INTO sample VALUES (-1); PRAGMA ignore_check_constraints = OFF');
            }
            backup.quickCheck.mockImplementation(sql => sqlite.prepare(sql).all());
            storage.files.set('backup-wal', 'changes');
            storage.files.set('documents/SQLite/budgie.db-wal', 'live-wal');
            storage.files.set('documents/SQLite/budgie.db-journal', 'live-journal');
            storage.files.set('documents/SQLite/restore-probe.db-shm', 'stale');
            storage.files.set('documents/SQLite/restore-probe.db-wal', 'stale');

            if (invalid) {
                expect(yield* Effect.flip(restoreDatabaseFromPickedBackup())).toMatchObject({ _tag: 'DatabaseIntegrityError' });
                expect(storage.events).toEqual([]);
                expect(storage.files.get('documents/SQLite/budgie.db-wal')).toBe('live-wal');
                expect(storage.files.get('documents/SQLite/budgie.db-journal')).toBe('live-journal');
            } else {
                yield* restoreDatabaseFromPickedBackup();
                expect(secrets.has('database_swap')).toBe(false);
                expect(storage.files.get('documents/SQLite/budgie.db.unopenable-0')).toBe('database');
                expect(storage.files.get('documents/SQLite/budgie.db.unopenable-0-wal')).toBe('live-wal');
                expect(storage.files.get('documents/SQLite/budgie.db.unopenable-0-journal')).toBe('live-journal');
                expect(storage.files.has('documents/SQLite/budgie.db-journal')).toBe(false);
            }

            expect(backup.quickCheck).toHaveBeenCalledTimes(1);
            expect(backup.quickCheck).toHaveBeenCalledWith('PRAGMA quick_check(1)');
            expect(storage.files.get('documents/SQLite/budgie.db')).toBe(invalid ? 'database' : 'backup+changes');
            expect([...storage.files.keys()].some(path => path.includes('restore-probe'))).toBe(false);
        }).pipe(Effect.scoped, Effect.provide(importDependenciesLayer))
    );

    it.effect.each(['budgie.db-journal', 'restore-probe.db', 'missing probe'])(
        'preserves the recovery database, sidecars and sync state after a failed move (%s)',
        failure =>
            Effect.gen(function* () {
                const store = yield* CloudSyncStateStore;
                yield* store.update({ stateSerialization: 'token', sharedStateSerialization: 'shared', resolvedLineageId: 'lineage' });
                secrets.set('user_pin', 'previous-pin');
                storage.files.set('documents/SQLite/budgie.db-wal', 'live-wal');
                storage.files.set('documents/SQLite/budgie.db-shm', 'live-shm');
                storage.files.set('documents/SQLite/budgie.db-journal', 'live-journal');
                storage.files.set('documents/SQLite/budgie.db.bak', 'previous-backup');
                const original = Object.fromEntries(storage.files);
                storage.failMoveFrom = `documents/SQLite/${failure}`;
                backup.quickCheck.mockImplementationOnce(() => {
                    if (failure === 'missing probe') {
                        storage.files.delete('documents/SQLite/restore-probe.db');
                    }

                    return [{ quick_check: 'ok' }];
                });

                expect(Exit.isFailure(yield* Effect.exit(restoreDatabaseFromPickedBackup()))).toBe(true);
                expect(backup.quickCheck).toHaveBeenCalledTimes(1);
                expect(Object.fromEntries(storage.files)).toEqual(original);
                expect(Object.fromEntries(secrets)).toEqual({ user_pin: 'previous-pin' });
            }).pipe(Effect.provide(importDependenciesLayer))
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
        }).pipe(Effect.provide(importDependenciesLayer))
    );
});
