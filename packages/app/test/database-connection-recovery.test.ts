import { beforeEach, vi } from 'bun:test';

import { CloudSyncRestorePhaseEnum, CloudSyncStateStore } from '@budgie/cloud-sync';
import { DEFAULT_SETTINGS, SettingsRepository } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Layer from 'effect/Layer';
import * as Reactivity from 'effect/reactivity/Reactivity';

import { emptyFn, isNotEmptyString } from '@rnw-community/shared';

import latestMigration from '../drizzle/latest-migration.json';
import { DatabaseChangeService } from '../src/@generic/drizzle/service/database-change.service';
import { DatabaseConnectionService } from '../src/@generic/drizzle/service/database-connection.service';
import { DatabaseLifecycleService } from '../src/@generic/drizzle/service/database-lifecycle.service';
import { DatabaseRekeyService } from '../src/@generic/drizzle/service/database-rekey.service';
import { DatabaseSwapService } from '../src/@generic/drizzle/service/database-swap.service';
import { openSqliteClient } from '../src/@generic/drizzle/utils/open-sqlite-client.util';
import { restoreDatabaseFromPickedBackup } from '../src/@generic/drizzle/utils/restore-database-from-picked-backup.util';
import { setAsideUnopenableDatabase } from '../src/@generic/drizzle/utils/set-aside-unopenable-database.util';
import { DatabaseImportService } from '../src/import/service/database-import.service';

import { resetStorage, storage } from './fixture/expo-file-system-fake';
import { secrets } from './fixture/expo-secure-store-fake';
import { importDependenciesLayer } from './fixture/import-dependencies-layer';
import { makeInertDbLayer } from './fixture/inert-db-layer';
import { makeInertSqlClient } from './fixture/inert-sql-client';

import type { CloudSyncStateInterface } from '@budgie/cloud-sync';

const migrationTimestamp = vi.hoisted(() => vi.fn<() => number | undefined>());
const quickCheck = vi.hoisted(() => vi.fn<(contents: string | undefined) => readonly unknown[]>(() => [{ quick_check: 'ok' }]));
const capturedStatements = vi.hoisted<{ current: string[][] | null; existingVectorTables: readonly string[] }>(() => ({
    current: null,
    existingVectorTables: []
}));

vi.mock('@lingui/core/macro', () => ({ msg: (message: unknown) => message, t: (parts: TemplateStringsArray) => parts.join('') }));
vi.mock('expo-secure-store', () => import('./fixture/expo-secure-store-fake'));
vi.mock('expo-document-picker', () => ({ getDocumentAsync: () => Promise.resolve({ canceled: false, assets: [{ uri: 'backup' }] }) }));
vi.mock('expo-file-system', () => import('./fixture/expo-file-system-fake'));
vi.mock('@effect/sql-sqlite-react-native/SqliteClient', async () => ({ withAsyncQuery: (await import('effect/Function')).identity }));
vi.mock('../src/@generic/utils/reload-app.util', () => import('./fixture/reload-app-fake'));
vi.mock('../src/@generic/drizzle/utils/resolve-backup-file.util', async () => {
    const Effect = await import('effect/Effect');

    return { resolveBackupFile: (uri: string) => Effect.succeed(uri) };
});
vi.mock('../src/@generic/drizzle/service/database-lifecycle.service', async () => {
    const Context = await import('effect/Context');

    return { DatabaseLifecycleService: Context.Service<object>('test/SwapLifecycle') };
});
vi.mock('../src/ai/service/ai-storage-replacement.service', async () => {
    const Context = await import('effect/Context');

    return { AiStorageReplacementService: Context.Service<object>('test/SwapStorage') };
});
vi.mock('../src/ai/service/ai-embedding-status.service', async () => {
    const Context = await import('effect/Context');

    return { AiEmbeddingStatusService: Context.Service<object>('test/SwapEmbedding') };
});
vi.mock('../src/auth/service/auth.service', async () => {
    const Context = await import('effect/Context');

    return { AuthService: Context.Service<object>('test/SwapAuth') };
});
vi.mock('../src/@generic/drizzle/utils/open-sqlite-client.util', async () => {
    const Effect = await import('effect/Effect');
    const { makeInertSqlClient: makeProbeClient, openSqliteFileClient } = await import('./fixture/inert-sql-client');
    const { storage: files } = await import('./fixture/expo-file-system-fake');
    const { DatabaseOpenError } = await import('../src/@generic/drizzle/error/database-open.error');

    return {
        openSqliteClient: vi.fn((filename: string, key: string | null) => {
            if (capturedStatements.current !== null) {
                return Effect.suspend(() => {
                    const clientStatements: string[] = [];
                    capturedStatements.current?.push(clientStatements);

                    return makeProbeClient(sql => {
                        clientStatements.push(sql);

                        if (sql.includes('FROM sqlite_master')) {
                            return capturedStatements.existingVectorTables.map(name => ({ name }));
                        }

                        return [];
                    });
                });
            }

            const uri = `documents/SQLite/${filename}`;
            const contents = files.files.get(uri);
            if (filename === 'auth-migration.db' && !isNotEmptyString(contents)) {
                files.files.set(uri, '');

                return makeProbeClient(sql => (sql === 'PRAGMA quick_check(1)' ? quickCheck('') : []));
            }

            return (contents?.split('@').at(1) ?? null) === key
                ? openSqliteFileClient(filename, quickCheck, migrationTimestamp())
                : Effect.fail(DatabaseOpenError.make({ cause: 'wrong key' }));
        })
    };
});

const previousState: CloudSyncStateInterface = {
    boundUserRecordName: 'owner',
    stateSerialization: 'token',
    sharedStateSerialization: 'shared',
    resolvedLineageId: 'lineage',
    restorePhase: CloudSyncRestorePhaseEnum.NONE,
    isHouseholdCleanupPending: false,
    householdOwnerDisplayName: null
};
const encodedPreviousState = JSON.stringify(previousState);
const progressedState = { ...previousState, stateSerialization: 'later-token' };
const encodedProgressedState = JSON.stringify(progressedState);
const importedState: CloudSyncStateInterface = {
    ...previousState,
    stateSerialization: null,
    sharedStateSerialization: null,
    resolvedLineageId: null,
    restorePhase: CloudSyncRestorePhaseEnum.PENDING
};
const killed = { files: new Map<string, string>(), secrets: new Map<string, string>() };

const copyInto = (target: Map<string, string>, source: ReadonlyMap<string, string>) => {
    target.clear();
    source.forEach((value, key) => target.set(key, value));
};
const takeSnapshot = () => {
    copyInto(killed.files, storage.files);
    copyInto(killed.secrets, secrets);
};
const restartAfterKill = Effect.sync(() => {
    storage.beforeTransfer = emptyFn;
    storage.afterTransfer = emptyFn;
    copyInto(storage.files, killed.files);
    copyInto(secrets, killed.secrets);
});
const killOnTransfer = (moment: 'beforeTransfer' | 'afterTransfer', sourceUri: string, run: Effect.Effect<unknown>) =>
    Effect.sync(() => {
        storage[moment] = uri => {
            if (uri === sourceUri) {
                takeSnapshot();
            }
        };
    }).pipe(Effect.andThen(run), Effect.andThen(restartAfterKill));

const exportDatabase = vi.fn(() => {
    storage.files.set('documents/SQLite/auth-migration.db', 'rekeyed@new-pin');
});
const exportLayer = makeInertDbLayer(
    makeInertSqlClient(sql => {
        if (sql === "SELECT sqlcipher_export('migrated')") {
            exportDatabase();
        }
    })
);

const servicesLayer = Layer.mergeAll(
    Layer.effect(DatabaseImportService, DatabaseImportService.make),
    Layer.effect(DatabaseRekeyService, DatabaseRekeyService.make)
).pipe(
    Layer.provide([
        Layer.mock(DatabaseLifecycleService)({
            run: (_operation, effect) => effect,
            close: () => Effect.sync(() => void storage.events.push('close'))
        }),
        Layer.mock(SettingsRepository)({
            update: () =>
                Effect.sync(() => {
                    storage.files.set('documents/SQLite/auth-migration.db-wal', 'settings');

                    return DEFAULT_SETTINGS;
                })
        }),
        importDependenciesLayer,
        Reactivity.layer
    ]),
    Layer.provideMerge(exportLayer)
);

const importBackup = (backupPin: string) =>
    Effect.exit(Effect.flatMap(DatabaseImportService, service => service.importFromUri('backup', backupPin))).pipe(
        Effect.provide(servicesLayer)
    );
const emergencyRestore = restoreDatabaseFromPickedBackup().pipe(Effect.provide(importDependenciesLayer));
const changePin = (onCommit: Effect.Effect<void>) =>
    Effect.flatMap(DatabaseRekeyService, service => service.rekey({ nextKey: 'new-pin' }, onCommit)).pipe(
        Effect.exit,
        Effect.provide(servicesLayer)
    );
const failKeychainWrite = (): never => {
    throw new Error('keychain unavailable');
};
const failImportMarkerRewrite = () => {
    const writes = vi.spyOn(secrets, 'set');
    storage.afterTransfer = uri => {
        if (uri === 'documents/cloud-sync-state.json.tmp') {
            storage.afterTransfer = emptyFn;
            writes.mockImplementationOnce(failKeychainWrite);
        }
    };

    return writes;
};
const storePin = Effect.sync(() => void secrets.set('user_pin', 'new-pin'));
const killBeforeStoringPin = changePin(Effect.sync(takeSnapshot).pipe(Effect.andThen(storePin))).pipe(Effect.andThen(restartAfterKill));
const boot = Effect.exit(
    Effect.flatMap(DatabaseConnectionService, () => Effect.void).pipe(
        Effect.provide(DatabaseConnectionService.layer.pipe(Layer.provide(Reactivity.layer)))
    )
);
const readSyncState = Effect.flatMap(CloudSyncStateStore, store => store.read).pipe(Effect.provide(importDependenciesLayer));
const databaseFiles = () => Object.fromEntries([...storage.files].filter(([path]) => path.startsWith('documents/SQLite/')));
const expectBoot = (files: Record<string, string>, pin: string) =>
    Effect.gen(function* () {
        expect(Exit.isSuccess(yield* boot)).toBe(true);
        expect(databaseFiles()).toEqual(files);
        expect(Object.fromEntries(secrets)).toEqual({ user_pin: pin });
    });

const expectPendingPinCleanup = Effect.gen(function* () {
    expect(Exit.isSuccess(yield* changePin(storePin))).toBe(true);
    expect(secrets.get('user_pin')).toBe('new-pin');
    expect(secrets.has('database_swap')).toBe(true);
    expect(Exit.isSuccess(yield* boot)).toBe(true);
    expect(secrets.get('user_pin')).toBe('new-pin');
    expect(secrets.has('database_swap')).toBe(true);
});

const startup = DatabaseConnectionService.make.pipe(
    Effect.provide(Layer.mergeAll(DatabaseChangeService.layer, DatabaseSwapService.layer).pipe(Layer.provideMerge(Reactivity.layer))),
    Effect.scoped
);

describe('connection startup recovery', () => {
    beforeEach(() => {
        resetStorage();
        secrets.clear();
        capturedStatements.current = null;
        capturedStatements.existingVectorTables = [];
        vi.mocked(openSqliteClient).mockClear();
    });

    it.effect('opens an intact database when a stale restore marker cannot be deleted', () =>
        Effect.gen(function* () {
            storage.files.set('documents/SQLite/budgie.db', 'intact');
            storage.files.set('documents/SQLite/pre-restore.db', 'older');
            storage.files.set('documents/SQLite/pre-restore.pending', '');
            storage.failDelete = 'documents/SQLite/pre-restore.pending';

            yield* startup;

            expect(openSqliteClient).toHaveBeenCalled();
            expect(storage.files.get('documents/SQLite/budgie.db')).toBe('intact');
            expect(storage.files.has('documents/SQLite/pre-restore.pending')).toBe(true);
        })
    );

    it.effect('clears a PIN left in the keychain by an earlier install when no database directory exists', () =>
        Effect.gen(function* () {
            secrets.set('user_pin', 'stale-pin');

            yield* startup;

            expect(openSqliteClient).toHaveBeenCalledWith('budgie.db', null);
            expect(secrets.has('user_pin')).toBe(false);
        })
    );

    it.effect('keeps the stored PIN when the database directory exists', () =>
        Effect.gen(function* () {
            storage.files.set('documents/SQLite/budgie.db', 'encrypted@pin');
            secrets.set('user_pin', 'pin');

            yield* startup;

            expect(secrets.get('user_pin')).toBe('pin');
        })
    );

    it.effect('sets every database file aside and starts on an empty database without the stored PIN', () =>
        Effect.gen(function* () {
            storage.files.set('documents/SQLite/budgie.db', 'unopenable@pin');
            storage.files.set('documents/SQLite/budgie.db-wal', 'wal');
            storage.files.set('documents/SQLite/budgie.db.bak', 'backup@pin');
            storage.files.set('documents/SQLite/budgie.db.replaced-1700000000000', 'replaced@pin');
            storage.files.set('documents/cloud-sync-state.json', encodedPreviousState);
            storage.files.set('documents/cloud-sync-state.json.tmp', encodedPreviousState);
            secrets.set('user_pin', 'pin');

            yield* setAsideUnopenableDatabase.pipe(Effect.provide(importDependenciesLayer));
            yield* startup;

            const setAside = [...storage.files].filter(([uri]) => uri.startsWith('documents/SQLite/budgie.db.unopenable-'));

            expect(setAside.map(([uri, contents]) => [uri.split('/').at(-1), contents])).toEqual([
                [expect.stringMatching(/^budgie\.db\.unopenable-\d+$/u), ''],
                ['budgie.db', 'unopenable@pin'],
                ['budgie.db-wal', 'wal'],
                ['budgie.db.bak', 'backup@pin'],
                ['budgie.db.replaced-1700000000000', 'replaced@pin']
            ]);
            expect(openSqliteClient).toHaveBeenCalledWith('budgie.db', null);
            expect(secrets.has('user_pin')).toBe(false);
            expect(storage.files.has('documents/cloud-sync-state.json')).toBe(false);
            expect(storage.files.has('documents/cloud-sync-state.json.tmp')).toBe(false);
        })
    );

    it.effect.each(['recovering', 'wal', 'shm', 'journal', 'copy', 'move'])('blocks SQLite open after failed %s and retries', failure =>
        Effect.gen(function* () {
            storage.files.set('documents/SQLite/pre-restore.db', 'original');
            storage.files.set('documents/SQLite/pre-restore.pending', '');
            storage.files.set('documents/SQLite/pre-restore.db.recovering', 'partial');
            storage.files.set('documents/SQLite/budgie.db-wal', 'wal');
            storage.files.set('documents/SQLite/budgie.db-shm', 'shm');
            storage.files.set('documents/SQLite/budgie.db-journal', 'journal');
            storage.failDelete = failure === 'recovering' ? 'documents/SQLite/pre-restore.db.recovering' : null;
            if (failure === 'wal' || failure === 'shm' || failure === 'journal') {
                storage.failDelete = `documents/SQLite/budgie.db-${failure}`;
            }
            storage.failCopy = failure === 'copy';
            storage.failMoveFrom = failure === 'move' ? 'documents/SQLite/pre-restore.db.recovering' : null;
            const error = yield* Effect.flip(startup);
            expect(error._tag).toBe('DatabaseOpenError');
            expect(openSqliteClient).not.toHaveBeenCalled();
            expect(storage.files.get('documents/SQLite/pre-restore.db')).toBe('original');
            expect(storage.files.has('documents/SQLite/pre-restore.pending')).toBe(true);
            expect(storage.files.has('documents/SQLite/budgie.db')).toBe(false);
            storage.failDelete = null;
            storage.failCopy = false;
            storage.failMoveFrom = null;
            yield* startup;
            expect(openSqliteClient).toHaveBeenCalled();
            expect(storage.files.get('documents/SQLite/budgie.db')).toBe('original');
            expect(storage.files.get('documents/SQLite/pre-restore.db')).toBe('original');
            expect(storage.files.has('documents/SQLite/pre-restore.pending')).toBe(false);
        })
    );

    it.effect('restores a database moved aside by an interrupted import when no live database exists', () =>
        Effect.gen(function* () {
            storage.files.set('documents/SQLite/budgie.db.replaced-1700000000000', 'original');
            storage.files.set('documents/SQLite/budgie.db.replaced-1700000000000-wal', 'original-wal');

            yield* startup;

            expect(openSqliteClient).toHaveBeenCalled();
            expect(storage.files.get('documents/SQLite/budgie.db')).toBe('original');
            expect(storage.files.get('documents/SQLite/budgie.db-wal')).toBe('original-wal');
            expect([...storage.files.keys()].filter(uri => uri.includes('.replaced-'))).toEqual([]);
        })
    );

    it.effect('restores only the newest moved-aside database', () =>
        Effect.gen(function* () {
            storage.files.set('documents/SQLite/budgie.db.replaced-900000000000', 'older');
            storage.files.set('documents/SQLite/budgie.db.replaced-1700000000000', 'newest');
            storage.files.set('documents/SQLite/budgie.db.replaced-1700000000000-shm', 'newest-shm');

            yield* startup;

            expect(storage.files.get('documents/SQLite/budgie.db')).toBe('newest');
            expect(storage.files.get('documents/SQLite/budgie.db-shm')).toBe('newest-shm');
            expect(storage.files.get('documents/SQLite/budgie.db.replaced-900000000000')).toBe('older');
            expect(storage.files.has('documents/SQLite/budgie.db.replaced-1700000000000')).toBe(false);
        })
    );

    it.effect('keeps a live database and leaves the moved-aside database in place', () =>
        Effect.gen(function* () {
            storage.files.set('documents/SQLite/budgie.db', 'live');
            storage.files.set('documents/SQLite/budgie.db-wal', 'live-wal');
            storage.files.set('documents/SQLite/budgie.db.replaced-1700000000000', 'original');
            storage.files.set('documents/SQLite/budgie.db.replaced-1700000000000-wal', 'original-wal');

            yield* startup;

            expect(openSqliteClient).toHaveBeenCalled();
            expect(storage.files.get('documents/SQLite/budgie.db')).toBe('live');
            expect(storage.files.get('documents/SQLite/budgie.db-wal')).toBe('live-wal');
            expect(storage.files.get('documents/SQLite/budgie.db.replaced-1700000000000')).toBe('original');
            expect(storage.files.get('documents/SQLite/budgie.db.replaced-1700000000000-wal')).toBe('original-wal');
        })
    );

    it.effect('restores the database left in the rekey backup when no live database exists', () =>
        Effect.gen(function* () {
            storage.files.set('documents/SQLite/budgie.db.bak', 'rekey-backup');

            yield* startup;

            expect(openSqliteClient).toHaveBeenCalled();
            expect(storage.files.get('documents/SQLite/budgie.db')).toBe('rekey-backup');
            expect(storage.files.has('documents/SQLite/budgie.db.bak')).toBe(false);
        })
    );

    it.effect('keeps a live database and leaves the rekey backup in place', () =>
        Effect.gen(function* () {
            storage.files.set('documents/SQLite/budgie.db', 'live');
            storage.files.set('documents/SQLite/budgie.db.bak', 'rekey-backup');

            yield* startup;

            expect(openSqliteClient).toHaveBeenCalled();
            expect(storage.files.get('documents/SQLite/budgie.db')).toBe('live');
            expect(storage.files.get('documents/SQLite/budgie.db.bak')).toBe('rekey-backup');
        })
    );

    it.effect('restores the rekey backup and leaves the moved-aside database in place', () =>
        Effect.gen(function* () {
            storage.files.set('documents/SQLite/budgie.db.bak', 'rekey-backup');
            storage.files.set('documents/SQLite/budgie.db.replaced-1700000000000', 'original');

            yield* startup;

            expect(storage.files.get('documents/SQLite/budgie.db')).toBe('rekey-backup');
            expect(storage.files.has('documents/SQLite/budgie.db.bak')).toBe(false);
            expect(storage.files.get('documents/SQLite/budgie.db.replaced-1700000000000')).toBe('original');
        })
    );

    it.effect('blocks SQLite open when the rekey backup cannot be restored and retries', () =>
        Effect.gen(function* () {
            storage.files.set('documents/SQLite/budgie.db.bak', 'rekey-backup');
            storage.failMoveFrom = 'documents/SQLite/budgie.db.bak';

            const error = yield* Effect.flip(startup);

            expect(error._tag).toBe('DatabaseOpenError');
            expect(openSqliteClient).not.toHaveBeenCalled();
            expect(storage.files.get('documents/SQLite/budgie.db.bak')).toBe('rekey-backup');
            storage.failMoveFrom = null;
            yield* startup;
            expect(storage.files.get('documents/SQLite/budgie.db')).toBe('rekey-backup');
        })
    );

    it.effect('blocks SQLite open when the moved-aside database cannot be restored and retries', () =>
        Effect.gen(function* () {
            storage.files.set('documents/SQLite/budgie.db.replaced-1700000000000', 'original');
            storage.failMoveFrom = 'documents/SQLite/budgie.db.replaced-1700000000000';

            const error = yield* Effect.flip(startup);

            expect(error._tag).toBe('DatabaseOpenError');
            expect(openSqliteClient).not.toHaveBeenCalled();
            expect(storage.files.get('documents/SQLite/budgie.db.replaced-1700000000000')).toBe('original');
            expect(storage.files.has('documents/SQLite/budgie.db')).toBe(false);
            storage.failMoveFrom = null;
            yield* startup;
            expect(openSqliteClient).toHaveBeenCalled();
            expect(storage.files.get('documents/SQLite/budgie.db')).toBe('original');
            expect(storage.files.has('documents/SQLite/budgie.db.replaced-1700000000000')).toBe(false);
        })
    );

    it.effect('opens a writer and two read-only WAL replicas with configured cache sizes', () =>
        Effect.gen(function* () {
            const statements: string[][] = [];
            capturedStatements.current = statements;

            const connection = yield* startup;
            capturedStatements.current = null;
            capturedStatements.existingVectorTables = [];

            expect(statements).toHaveLength(3);
            expect(connection.db.$replicas).toHaveLength(2);
            expect(statements[0]).toContain('PRAGMA cache_size = -20000');
            expect(statements[0].some(sql => sql.includes('CREATE VIRTUAL TABLE') && sql.includes('merchant_embedding_vec'))).toBe(true);
            expect(statements[0].some(sql => sql.includes('CREATE VIRTUAL TABLE') && sql.includes('comment_embedding_vec'))).toBe(true);
            expect(statements[0].some(sql => sql.includes('title_embedding_vec'))).toBe(false);
            expect(statements[1]).toContain('PRAGMA query_only = 1');
            expect(statements[1]).toContain('PRAGMA cache_size = -12000');
            expect(statements[2]).toContain('PRAGMA query_only = 1');
            expect(statements[2]).toContain('PRAGMA cache_size = -12000');
        })
    );

    it.effect('skips creating vec0 virtual tables when they already exist in sqlite_master', () =>
        Effect.gen(function* () {
            const statements: string[][] = [];
            capturedStatements.current = statements;
            capturedStatements.existingVectorTables = ['merchant_embedding_vec', 'comment_embedding_vec'];

            yield* startup;
            capturedStatements.current = null;

            expect(statements[0].some(sql => sql.includes('CREATE VIRTUAL TABLE'))).toBe(false);
        })
    );
});

describe('database swap recovery after a kill', () => {
    beforeEach(() => {
        resetStorage();
        secrets.clear();
        quickCheck.mockClear();
        killed.files.clear();
        killed.secrets.clear();
        secrets.set('user_pin', 'old-pin');
        storage.files.set('documents/SQLite/budgie.db', 'original@old-pin');
        storage.files.set('backup', 'imported@backup-pin');
        storage.files.set('backup-wal', 'wal-rows');
        storage.files.set('documents/cloud-sync-state.json', encodedPreviousState);
    });

    it.effect.each(['beforeTransfer', 'afterTransfer'] as const)('recovers a picked backup interrupted at %s of the probe', moment =>
        Effect.gen(function* () {
            storage.files.set('backup', 'imported@old-pin');
            storage.files.set('documents/SQLite/budgie.db', 'unreadable@unknown-pin');
            storage.files.set('documents/SQLite/budgie.db-wal', 'original-wal');
            storage.files.set('documents/SQLite/budgie.db-shm', 'original-shm');
            storage.files.set('documents/SQLite/budgie.db-journal', 'original-journal');
            storage.files.set('documents/SQLite/budgie.db.bak', 'older@old-pin');
            yield* killOnTransfer(moment, 'documents/SQLite/restore-probe.db', Effect.orDie(emergencyRestore));

            expect(secrets.has('database_swap')).toBe(true);
            expect(yield* readSyncState).toEqual(previousState);
            const promoted = moment === 'afterTransfer';
            expect(Exit.isSuccess(yield* boot)).toBe(promoted);
            expect(Object.fromEntries(secrets)).toEqual({ user_pin: 'old-pin' });
            expect(yield* readSyncState).toEqual(promoted ? importedState : previousState);
            const original = promoted ? 'documents/SQLite/budgie.db.unopenable-0' : 'documents/SQLite/budgie.db';
            expect(storage.files.get(original)).toBe('unreadable@unknown-pin');
            expect(storage.files.get(`${original}-wal`)).toBe('original-wal');
            expect(storage.files.get(`${original}-shm`)).toBe('original-shm');
            expect(storage.files.get(`${original}-journal`)).toBe('original-journal');

            if (!promoted) {
                yield* emergencyRestore;
            }
            expect(storage.files.get('documents/SQLite/budgie.db')).toBe('imported+wal-rows@old-pin');
            expect(secrets.has('database_swap')).toBe(false);
            expect(yield* readSyncState).toEqual(importedState);
        })
    );

    it.effect('clears an interrupted picked restore with no original before promoting a fallback', () =>
        Effect.gen(function* () {
            storage.files.delete('documents/SQLite/budgie.db');
            storage.files.set('documents/SQLite/budgie.db.bak', 'fallback@old-pin');
            storage.files.set('backup', 'imported@old-pin');
            yield* killOnTransfer('beforeTransfer', 'documents/SQLite/restore-probe.db', Effect.orDie(emergencyRestore));

            const deletes = vi.spyOn(secrets, 'delete').mockImplementationOnce(failKeychainWrite);
            const error = yield* Effect.flip(startup);
            deletes.mockRestore();

            expect(error._tag).toBe('DatabaseOpenError');
            expect(secrets.has('database_swap')).toBe(true);
            expect(storage.files.has('documents/SQLite/budgie.db')).toBe(false);
            yield* startup;
            expect(secrets.has('database_swap')).toBe(false);
            expect(storage.files.get('documents/SQLite/budgie.db')).toBe('fallback@old-pin');
            yield* startup;
            expect(yield* readSyncState).toEqual(previousState);
        })
    );

    it.effect('resets sync after a picked backup was promoted without an original database', () =>
        Effect.gen(function* () {
            storage.files.delete('documents/SQLite/budgie.db');
            storage.files.set('backup', 'imported@old-pin');
            yield* killOnTransfer('afterTransfer', 'documents/SQLite/restore-probe.db', Effect.orDie(emergencyRestore));

            expect(yield* readSyncState).toEqual(previousState);
            yield* expectBoot({ 'documents/SQLite/budgie.db': 'imported+wal-rows@old-pin' }, 'old-pin');
            expect(yield* readSyncState).toEqual(importedState);
        })
    );

    it.effect('restores the original database, PIN and sync state when an import is killed after the move-aside', () =>
        Effect.gen(function* () {
            storage.files.set('documents/SQLite/budgie.db-journal', 'original-journal');
            yield* killOnTransfer('beforeTransfer', 'documents/SQLite/import-temp.db', importBackup('backup-pin'));

            yield* expectBoot(
                {
                    'documents/SQLite/budgie.db': 'original@old-pin',
                    'documents/SQLite/budgie.db-journal': 'original-journal',
                    'documents/SQLite/import-temp.db': 'imported+wal-rows@backup-pin'
                },
                'old-pin'
            );
            expect(yield* readSyncState).toEqual(previousState);
        })
    );

    it.effect('preserves edits and sync progress after an interrupted cloud restore leaves a stale swap marker', () =>
        Effect.gen(function* () {
            storage.files.set('backup', 'imported@old-pin');
            storage.files.set('documents/SQLite/budgie.db-wal', 'original-wal');
            storage.files.set('documents/SQLite/pre-restore.db', 'safety@old-pin');
            storage.files.set('documents/SQLite/pre-restore.pending', '');
            yield* killOnTransfer('beforeTransfer', 'documents/SQLite/import-temp.db', importBackup('old-pin'));

            const deletes = vi.spyOn(secrets, 'delete').mockImplementationOnce(failKeychainWrite);
            const result = yield* boot;
            deletes.mockRestore();

            expect(Exit.isSuccess(result)).toBe(true);
            expect(secrets.has('database_swap')).toBe(true);
            expect(storage.files.has('documents/SQLite/pre-restore.pending')).toBe(false);
            expect(storage.files.has('documents/SQLite/budgie.db.replaced-0')).toBe(false);
            expect(storage.files.get('documents/SQLite/budgie.db')).toBe('original@old-pin');
            expect(storage.files.get('documents/SQLite/budgie.db-wal')).toBe('original-wal');
            expect(yield* readSyncState).toEqual(previousState);

            storage.files.set('documents/SQLite/budgie.db-wal', 'queued-changes');
            storage.files.set('documents/cloud-sync-state.json', encodedProgressedState);
            yield* expectBoot(
                {
                    'documents/SQLite/budgie.db': 'original@old-pin',
                    'documents/SQLite/budgie.db-wal': 'queued-changes',
                    'documents/SQLite/pre-restore.db': 'safety@old-pin',
                    'documents/SQLite/import-temp.db': 'imported+wal-rows@old-pin'
                },
                'old-pin'
            );
            expect(yield* readSyncState).toEqual(progressedState);
        })
    );

    it.effect('prefers the cloud safety copy over legacy backups when the marked backup is missing', () =>
        Effect.gen(function* () {
            storage.files.set('documents/SQLite/pre-restore.db', 'safety@old-pin');
            storage.files.set('documents/SQLite/pre-restore.pending', '');
            storage.files.set('documents/SQLite/budgie.db.bak', 'legacy@old-pin');
            yield* killOnTransfer('beforeTransfer', 'documents/SQLite/import-temp.db', importBackup('backup-pin'));
            storage.files.delete('documents/SQLite/budgie.db.replaced-0');
            storage.files.set('documents/SQLite/budgie.db-journal', 'stale-journal');

            yield* expectBoot(
                {
                    'documents/SQLite/budgie.db': 'safety@old-pin',
                    'documents/SQLite/budgie.db.bak': 'legacy@old-pin',
                    'documents/SQLite/pre-restore.db': 'safety@old-pin',
                    'documents/SQLite/import-temp.db': 'imported+wal-rows@backup-pin'
                },
                'old-pin'
            );
            expect(yield* readSyncState).toEqual(previousState);
        })
    );

    it.effect('finishes an import killed after the new database was moved in with the rows of its WAL', () =>
        Effect.gen(function* () {
            storage.files.set('documents/SQLite/budgie.db-journal', 'original-journal');
            yield* killOnTransfer('afterTransfer', 'documents/SQLite/import-temp.db', importBackup('backup-pin'));

            yield* expectBoot({ 'documents/SQLite/budgie.db': 'imported+wal-rows@backup-pin' }, 'backup-pin');
            expect(yield* readSyncState).toEqual(importedState);
        })
    );

    it.effect('rolls back the import when the completed sync reset cannot be recorded', () =>
        Effect.gen(function* () {
            const writes = failImportMarkerRewrite();
            const result = yield* importBackup('backup-pin');
            writes.mockRestore();

            expect(Exit.isFailure(result)).toBe(true);
            expect(databaseFiles()).toEqual({ 'documents/SQLite/budgie.db': 'original@old-pin' });
            expect(Object.fromEntries(secrets)).toEqual({ user_pin: 'old-pin' });
            expect(yield* readSyncState).toEqual(previousState);
        })
    );

    it.effect('blocks startup until the import reset is recorded and preserves later edits and sync progress during cleanup', () =>
        Effect.gen(function* () {
            yield* killOnTransfer('afterTransfer', 'documents/SQLite/import-temp.db', importBackup('backup-pin'));
            storage.failDelete = 'documents/SQLite/budgie.db.replaced-0';
            const marker = secrets.get('database_swap');
            const writes = failImportMarkerRewrite();
            const error = yield* Effect.flip(startup);
            writes.mockRestore();

            expect(error._tag).toBe('DatabaseOpenError');
            expect(secrets.get('database_swap')).toBe(marker);
            expect(yield* readSyncState).toEqual(importedState);
            expect(Exit.isSuccess(yield* boot)).toBe(true);
            expect(yield* readSyncState).toEqual(importedState);
            expect(storage.files.get(storage.failDelete)).toBe('original@old-pin');
            expect(secrets.has('database_swap')).toBe(true);

            storage.files.set('documents/SQLite/budgie.db-wal', 'queued-changes');
            storage.files.set('documents/cloud-sync-state.json', encodedPreviousState);
            expect(Exit.isSuccess(yield* boot)).toBe(true);
            expect(yield* readSyncState).toEqual(previousState);
            expect(secrets.has('database_swap')).toBe(true);

            storage.failDelete = null;
            yield* expectBoot(
                {
                    'documents/SQLite/budgie.db': 'imported+wal-rows@backup-pin',
                    'documents/SQLite/budgie.db-wal': 'queued-changes'
                },
                'backup-pin'
            );
            expect(yield* readSyncState).toEqual(previousState);
        })
    );

    it.effect.each(['missing', 'empty'])('keeps the original database and PIN when the export is %s', outcome =>
        Effect.gen(function* () {
            exportDatabase.mockImplementationOnce(() => {
                if (outcome === 'empty') {
                    storage.files.set('documents/SQLite/auth-migration.db', '');
                }
            });
            storage.files.set('documents/SQLite/budgie.db-wal', 'original-wal');
            const original = databaseFiles();
            const service = yield* DatabaseRekeyService;

            expect(yield* Effect.flip(service.rekey({ nextKey: 'new-pin' }, storePin))).toMatchObject({ _tag: 'DatabaseIntegrityError' });
            expect(databaseFiles()).toEqual(original);
            expect(storage.events).toEqual([]);
            expect(Object.fromEntries(secrets)).toEqual({ user_pin: 'old-pin' });
        }).pipe(Effect.provide(servicesLayer))
    );

    it.effect('changes the PIN after an OTA rollback leaves the live database on a newer schema', () =>
        Effect.gen(function* () {
            migrationTimestamp.mockReturnValueOnce(latestMigration.createdAt + 1);

            expect(Exit.isSuccess(yield* changePin(storePin))).toBe(true);
            expect(quickCheck).toHaveBeenCalledWith('rekeyed@new-pin');
            yield* expectBoot({ 'documents/SQLite/budgie.db': 'rekeyed@new-pin' }, 'new-pin');
        })
    );

    it.effect.each([true, false])('rejects a corrupt export before changing the PIN with settings update %s', updateSettings =>
        Effect.gen(function* () {
            storage.files.set('documents/SQLite/budgie.db.bak', 'previous-backup');
            storage.files.set('documents/SQLite/budgie.db-wal', 'live-wal');
            const original = Object.fromEntries(storage.files);
            quickCheck.mockReturnValueOnce([{ quick_check: 'corrupt' }]);
            const service = yield* DatabaseRekeyService;
            const params = {
                nextKey: 'new-pin',
                ...(updateSettings && { nextSettings: { isBiometricEnabled: false, isPinEnabled: true } })
            };

            expect(yield* Effect.flip(service.rekey(params, storePin))).toMatchObject({ _tag: 'DatabaseIntegrityError' });
            expect(quickCheck).toHaveBeenCalledTimes(1);
            expect(quickCheck).toHaveBeenCalledWith(updateSettings ? 'rekeyed+settings@new-pin' : 'rekeyed@new-pin');
            expect(storage.events).toEqual([]);
            expect(Object.fromEntries(storage.files)).toEqual(original);
            expect(Object.fromEntries(secrets)).toEqual({ user_pin: 'old-pin' });
        }).pipe(Effect.provide(servicesLayer))
    );

    it.effect.each(['auth-migration.db', 'budgie.db-journal'])(
        'preserves sidecars, the prior backup and PIN when moving %s fails during rekey',
        filename =>
            Effect.gen(function* () {
                storage.files.set('documents/SQLite/budgie.db.bak', 'previous-backup');
                storage.files.set('documents/SQLite/budgie.db-wal', 'live-wal');
                storage.files.set('documents/SQLite/budgie.db-shm', 'live-shm');
                storage.files.set('documents/SQLite/budgie.db-journal', 'live-journal');
                const original = Object.fromEntries(storage.files);
                storage.failMoveFrom = `documents/SQLite/${filename}`;

                expect(Exit.isFailure(yield* changePin(storePin))).toBe(true);
                expect(Object.fromEntries(storage.files)).toEqual(original);
                expect(Object.fromEntries(secrets)).toEqual({ user_pin: 'old-pin' });
            })
    );

    it.effect('keeps the old PIN when a PIN change is killed between the two moves', () =>
        Effect.gen(function* () {
            yield* killOnTransfer('beforeTransfer', 'documents/SQLite/auth-migration.db', changePin(storePin));

            yield* expectBoot(
                { 'documents/SQLite/budgie.db': 'original@old-pin', 'documents/SQLite/auth-migration.db': 'rekeyed@new-pin' },
                'old-pin'
            );
        })
    );

    it.effect('promotes the new PIN when a PIN change is killed after the new database is in place', () =>
        Effect.gen(function* () {
            storage.files.set('documents/SQLite/budgie.db-journal', 'stale-journal');
            yield* killBeforeStoringPin;

            yield* expectBoot({ 'documents/SQLite/budgie.db': 'rekeyed@new-pin' }, 'new-pin');
        })
    );

    it.effect('opens with the stored PIN and keeps a stale rekey backup when the PIN change never moved a file', () =>
        Effect.gen(function* () {
            yield* killOnTransfer('beforeTransfer', 'documents/SQLite/budgie.db', changePin(storePin));
            storage.files.set('documents/SQLite/budgie.db.bak', 'stale@older-pin');

            yield* expectBoot(
                {
                    'documents/SQLite/budgie.db': 'original@old-pin',
                    'documents/SQLite/budgie.db.bak': 'stale@older-pin',
                    'documents/SQLite/auth-migration.db': 'rekeyed@new-pin'
                },
                'old-pin'
            );
        })
    );

    it.effect('restores the old PIN with the old database when a committed PIN change rolls back', () =>
        Effect.gen(function* () {
            expect(Exit.isFailure(yield* changePin(storePin.pipe(Effect.andThen(Effect.die('after commit')))))).toBe(true);

            yield* expectBoot({ 'documents/SQLite/budgie.db': 'original@old-pin' }, 'old-pin');
        })
    );

    it.effect.each(['beforeTransfer', 'afterTransfer'] as const)('recovers from a kill at %s during unlock grant rollback', moment =>
        Effect.gen(function* () {
            const failedGrant = changePin(storePin.pipe(Effect.andThen(Effect.die('grant failed'))));

            yield* killOnTransfer(moment, 'documents/SQLite/budgie.db.replaced-0', failedGrant);

            expect(secrets.has('database_swap')).toBe(true);
            yield* expectBoot({ 'documents/SQLite/budgie.db': 'original@old-pin' }, 'old-pin');
        })
    );

    it.effect('restores the import PIN and sync state before moving the original back', () =>
        Effect.gen(function* () {
            storage.afterTransfer = uri => {
                if (uri === 'documents/cloud-sync-state.json.tmp') {
                    storage.afterTransfer = emptyFn;
                    throw new Error('sync state commit failed');
                }
            };
            yield* killOnTransfer('beforeTransfer', 'documents/SQLite/budgie.db.replaced-0', importBackup('backup-pin'));

            expect(secrets.has('database_swap')).toBe(true);
            yield* expectBoot({ 'documents/SQLite/budgie.db': 'original@old-pin' }, 'old-pin');
            expect(yield* readSyncState).toEqual(previousState);
        })
    );

    it.effect('keeps both databases and the marker for startup if restoring the old PIN fails', () =>
        Effect.gen(function* () {
            const writes = vi.spyOn(secrets, 'set');
            const failedGrant = Effect.gen(function* () {
                yield* storePin;
                writes.mockImplementationOnce(failKeychainWrite);

                return yield* Effect.die('grant failed');
            });

            const result = yield* changePin(failedGrant);
            writes.mockRestore();

            expect(Exit.isFailure(result)).toBe(true);
            expect(secrets.has('database_swap')).toBe(true);
            expect(databaseFiles()).toEqual({
                'documents/SQLite/budgie.db': 'rekeyed@new-pin',
                'documents/SQLite/budgie.db.replaced-0': 'original@old-pin'
            });
            yield* expectBoot({ 'documents/SQLite/budgie.db': 'rekeyed@new-pin' }, 'new-pin');
        })
    );

    it.effect('deletes the plaintext original before clearing the marker and refuses to overwrite a stuck marker', () =>
        Effect.gen(function* () {
            secrets.clear();
            storage.files.set('documents/SQLite/budgie.db', 'plaintext');
            const deletes = vi.spyOn(secrets, 'delete').mockImplementationOnce(failKeychainWrite);
            const result = yield* changePin(storePin);
            deletes.mockRestore();

            expect(Exit.isSuccess(result)).toBe(true);
            expect(databaseFiles()).toEqual({ 'documents/SQLite/budgie.db': 'rekeyed@new-pin' });
            expect(secrets.get('user_pin')).toBe('new-pin');
            const marker = secrets.get('database_swap');
            expect(marker).toBeDefined();
            expect(Exit.isFailure(yield* importBackup('backup-pin'))).toBe(true);
            expect(yield* Effect.flip(emergencyRestore)).toMatchObject({ _tag: 'DatabaseIntegrityError' });
            expect(Exit.isFailure(yield* changePin(storePin))).toBe(true);
            expect(secrets.get('database_swap')).toBe(marker);
            expect(storage.events.filter(event => event === 'close')).toHaveLength(1);
            yield* expectBoot({ 'documents/SQLite/budgie.db': 'rekeyed@new-pin' }, 'new-pin');
        })
    );

    it.effect.each(['-wal', ''])('retries first PIN cleanup when deleting the plaintext original%s keeps failing', suffix =>
        Effect.gen(function* () {
            const original = 'documents/SQLite/budgie.db.replaced-0';
            secrets.clear();
            storage.files.set('documents/SQLite/budgie.db', 'plaintext');
            storage.files.set('documents/SQLite/budgie.db-wal', 'plaintext-wal');
            storage.failDelete = `${original}${suffix}`;

            yield* expectPendingPinCleanup;
            expect(databaseFiles()).toEqual({
                'documents/SQLite/budgie.db': 'rekeyed@new-pin',
                [original]: 'plaintext',
                ...(suffix === '-wal' && { [storage.failDelete]: 'plaintext-wal' })
            });

            storage.failDelete = null;
            yield* expectBoot({ 'documents/SQLite/budgie.db': 'rekeyed@new-pin' }, 'new-pin');
        })
    );

    it.effect.each(['-wal', ''])('keeps the committed PIN and retries legacy backup%s cleanup before another swap', suffix =>
        Effect.gen(function* () {
            const legacyBackup = 'documents/SQLite/budgie.db.bak';
            storage.files.set(legacyBackup, 'previous-backup');
            storage.files.set(`${legacyBackup}-wal`, 'previous-wal');
            storage.failDelete = `${legacyBackup}${suffix}`;

            yield* expectPendingPinCleanup;
            expect(databaseFiles()).toEqual({
                'documents/SQLite/budgie.db': 'rekeyed@new-pin',
                'documents/SQLite/budgie.db.replaced-0': 'original@old-pin',
                [legacyBackup]: 'previous-backup',
                ...(suffix === '-wal' && { [storage.failDelete]: 'previous-wal' })
            });
            expect(Exit.isFailure(yield* importBackup('backup-pin'))).toBe(true);
            expect(Exit.isFailure(yield* changePin(storePin))).toBe(true);
            expect(quickCheck).toHaveBeenCalledTimes(1);

            storage.failDelete = null;
            yield* expectBoot({ 'documents/SQLite/budgie.db': 'rekeyed@new-pin' }, 'new-pin');
        })
    );

    it.effect('leaves files and keys untouched when no key opens the live database', () =>
        Effect.gen(function* () {
            yield* killBeforeStoringPin;
            storage.files.set('documents/SQLite/budgie.db', 'rekeyed@unknown-pin');
            const filesBefore = databaseFiles();
            const secretsBefore = Object.fromEntries(secrets);

            expect(Exit.isFailure(yield* boot)).toBe(true);
            expect(databaseFiles()).toEqual(filesBefore);
            expect(Object.fromEntries(secrets)).toEqual(secretsBefore);
        })
    );

    it.effect('leaves only the PIN behind after a successful import and PIN change', () =>
        Effect.gen(function* () {
            expect(Exit.isSuccess(yield* importBackup('backup-pin'))).toBe(true);
            expect(Object.fromEntries(secrets)).toEqual({ user_pin: 'backup-pin' });
            expect(yield* readSyncState).toEqual(importedState);

            storage.files.set('documents/SQLite/budgie.db', 'imported@old-pin');
            secrets.set('user_pin', 'old-pin');
            expect(Exit.isSuccess(yield* changePin(storePin))).toBe(true);
            expect(databaseFiles()).toEqual({ 'documents/SQLite/budgie.db': 'rekeyed@new-pin' });
            expect(Object.fromEntries(secrets)).toEqual({ user_pin: 'new-pin' });
        })
    );
});
