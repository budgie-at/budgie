import { afterEach, beforeEach, vi } from 'bun:test';
import { inspect } from 'node:util';

import { CloudSyncRestorePhaseEnum, CloudSyncStateStore } from '@budgie/cloud-sync';
import { SettingsRepository } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Fiber from 'effect/Fiber';
import * as Layer from 'effect/Layer';
import * as Logger from 'effect/Logger';
import * as Reactivity from 'effect/reactivity/Reactivity';
import * as Scope from 'effect/Scope';
import * as TestClock from 'effect/testing/TestClock';

import { DatabaseOpenError } from '../src/@generic/drizzle/error/database-open.error';
import { DatabaseChangeService } from '../src/@generic/drizzle/service/database-change.service';
import { DatabaseConnectionService } from '../src/@generic/drizzle/service/database-connection.service';
import { DatabaseLifecycleService } from '../src/@generic/drizzle/service/database-lifecycle.service';
import { DatabaseRekeyService } from '../src/@generic/drizzle/service/database-rekey.service';
import { DatabaseSwapService } from '../src/@generic/drizzle/service/database-swap.service';
import { RawDatabaseKeyStore } from '../src/@generic/drizzle/service/raw-database-key-store.service';
import { openSqliteClient } from '../src/@generic/drizzle/utils/open-sqlite-client.util';
import { persistDatabaseKey } from '../src/@generic/drizzle/utils/persist-database-key.util';
import { setAsideUnopenableDatabase } from '../src/@generic/drizzle/utils/set-aside-unopenable-database.util';
import { DatabaseImportService } from '../src/import/service/database-import.service';

import { resetStorage, storage } from './fixture/expo-file-system-fake';
import { failures, resetSecureStore, secrets } from './fixture/expo-secure-store-fake';
import { importDependenciesLayer } from './fixture/import-dependencies-layer';
import { inertDbLayer } from './fixture/inert-db-layer';
import { inertSqlClient, makeInertSqlClient } from './fixture/inert-sql-client';
import { deriveRawKeyWithNode, RAW_KEY_ENTRY, readFakeSalt } from './fixture/raw-database-key';

import type { CloudSyncStateInterface } from '@budgie/cloud-sync';

const nextOpens = vi.hoisted<Effect.Effect<unknown, unknown, Scope.Scope | Reactivity.Reactivity>[]>(() => []);
const closeWrites = vi.hoisted(() => new Map<string, string>());
const heldCachedKey = vi.hoisted(() => new Map<string, PromiseWithResolvers<void>>());
const capturedStatements = vi.hoisted<{ current: string[][] | null; existingVectorTables: readonly string[] }>(() => ({
    current: null,
    existingVectorTables: []
}));

vi.mock('expo-file-system', () => import('./fixture/expo-file-system-fake'));
vi.mock('expo-secure-store', async () => {
    const fake = await import('./fixture/expo-secure-store-fake');
    const holdCachedKey = <A>(operation: string, entryKey: string, call: () => Promise<A>) =>
        (entryKey === 'database_raw_key' ? heldCachedKey.get(operation)?.promise.then(call) : undefined) ?? call();

    return {
        ...fake,
        getItemAsync: (...parameters: Parameters<typeof fake.getItemAsync>) =>
            holdCachedKey('read', parameters[0], () => fake.getItemAsync(...parameters)),
        setItemAsync: (...parameters: Parameters<typeof fake.setItemAsync>) =>
            holdCachedKey('write', parameters[0], () => fake.setItemAsync(...parameters)),
        deleteItemAsync: (...parameters: Parameters<typeof fake.deleteItemAsync>) =>
            holdCachedKey('delete', parameters[0], () => fake.deleteItemAsync(...parameters))
    };
});
vi.mock('@lingui/core/macro', () => ({ msg: (message: unknown) => message, t: (parts: TemplateStringsArray) => parts.join('') }));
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
    const { makeInertSqlClient, openSqliteFileClient } = await import('./fixture/inert-sql-client');
    const { opensFakeDatabase } = await import('./fixture/raw-database-key');
    const { storage: files } = await import('./fixture/expo-file-system-fake');
    const { DatabaseOpenError } = await import('../src/@generic/drizzle/error/database-open.error');

    return {
        openSqliteClient: vi.fn((filename: string, key: string | null) => {
            const nextOpen = nextOpens.shift();

            if (nextOpen !== undefined) {
                return nextOpen;
            }

            if (capturedStatements.current !== null) {
                return Effect.suspend(() => {
                    const clientStatements: string[] = [];
                    capturedStatements.current?.push(clientStatements);

                    return makeInertSqlClient(sql => {
                        clientStatements.push(sql);

                        if (sql.includes('FROM sqlite_master')) {
                            return capturedStatements.existingVectorTables.map(name => ({ name }));
                        }

                        return [];
                    });
                });
            }

            return opensFakeDatabase(files.files.get(`documents/SQLite/${filename}`), key)
                ? openSqliteFileClient(filename)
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
    storage.beforeTransfer = () => void 0;
    storage.afterTransfer = () => void 0;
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

const servicesLayer = Layer.mergeAll(
    Layer.effect(DatabaseImportService, DatabaseImportService.make),
    Layer.effect(DatabaseRekeyService, DatabaseRekeyService.make)
).pipe(
    Layer.provide([
        Layer.mock(DatabaseLifecycleService)({
            run: (_operation, effect) => effect,
            close: () => Effect.sync(() => void closeWrites.forEach((contents, uri) => storage.files.set(uri, contents)))
        }),
        Layer.mock(SettingsRepository)({}),
        importDependenciesLayer,
        Reactivity.layer
    ]),
    Layer.provideMerge(inertDbLayer)
);

const importBackup = (backupPin: string) =>
    Effect.exit(Effect.flatMap(DatabaseImportService, service => service.importFromUri('backup', backupPin))).pipe(
        Effect.provide(servicesLayer)
    );
const changePin = (onCommit: Effect.Effect<void>) =>
    Effect.sync(() => closeWrites.set('documents/SQLite/auth-migration.db', 'rekeyed@new-pin')).pipe(
        Effect.andThen(Effect.flatMap(DatabaseRekeyService, service => service.rekey({ nextKey: 'new-pin' }, onCommit))),
        Effect.exit,
        Effect.provide(servicesLayer)
    );
const storePin = Effect.sync(() => void secrets.set('user_pin', 'new-pin'));
const killBeforeStoringPin = changePin(Effect.sync(takeSnapshot).pipe(Effect.andThen(storePin))).pipe(Effect.andThen(restartAfterKill));
const settle = Effect.repeat(TestClock.adjust(0), { times: 20 });
const openAtStartup = Effect.exit(
    Effect.flatMap(DatabaseConnectionService, () => Effect.void).pipe(
        Effect.provide(DatabaseConnectionService.layer.pipe(Layer.provide(Reactivity.layer)))
    )
);
const boot = Effect.tap(openAtStartup, () => settle);
const readSyncState = Effect.flatMap(CloudSyncStateStore, store => store.read).pipe(Effect.provide(importDependenciesLayer));
const databaseFiles = () => Object.fromEntries([...storage.files].filter(([path]) => path.startsWith('documents/SQLite/')));
const expectBoot = (files: Record<string, string>, pin: string) =>
    Effect.gen(function* () {
        expect(Exit.isSuccess(yield* boot)).toBe(true);
        expect(databaseFiles()).toEqual(files);
        expect(Object.fromEntries(secrets)).toEqual({ user_pin: pin });
    });

const startup = DatabaseConnectionService.make.pipe(
    Effect.provide(
        Layer.mergeAll(DatabaseChangeService.layer, DatabaseSwapService.layer, RawDatabaseKeyStore.layer).pipe(
            Layer.provideMerge(Reactivity.layer)
        )
    ),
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

    it.effect.each(['recovering', 'wal', 'shm', 'copy', 'move'])('blocks SQLite open after failed %s and retries', failure =>
        Effect.gen(function* () {
            storage.files.set('documents/SQLite/pre-restore.db', 'original');
            storage.files.set('documents/SQLite/pre-restore.pending', '');
            storage.files.set('documents/SQLite/pre-restore.db.recovering', 'partial');
            storage.files.set('documents/SQLite/budgie.db-wal', 'wal');
            storage.files.set('documents/SQLite/budgie.db-shm', 'shm');
            storage.failDelete = failure === 'recovering' ? 'documents/SQLite/pre-restore.db.recovering' : null;
            if (failure === 'wal' || failure === 'shm') {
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
        closeWrites.clear();
        secrets.set('user_pin', 'old-pin');
        storage.files.set('documents/SQLite/budgie.db', 'original@old-pin');
        storage.files.set('backup', 'imported@backup-pin');
        storage.files.set('backup-wal', 'wal-rows');
        storage.files.set('documents/cloud-sync-state.json', encodedPreviousState);
    });

    it.effect('restores the original database, PIN and sync state when an import is killed after the move-aside', () =>
        Effect.gen(function* () {
            yield* killOnTransfer('beforeTransfer', 'documents/SQLite/import-temp.db', importBackup('backup-pin'));

            yield* expectBoot(
                {
                    'documents/SQLite/budgie.db': 'original@old-pin',
                    'documents/SQLite/import-temp.db': 'imported+wal-rows@backup-pin'
                },
                'old-pin'
            );
            expect(yield* readSyncState).toEqual(previousState);
        })
    );

    it.effect('keeps the moved-aside database when a cloud restore is killed after the move-aside', () =>
        Effect.gen(function* () {
            storage.files.set('backup', 'imported@old-pin');
            storage.files.set('documents/SQLite/pre-restore.db', 'original@old-pin');
            storage.files.set('documents/SQLite/pre-restore.pending', '');
            yield* killOnTransfer('beforeTransfer', 'documents/SQLite/import-temp.db', importBackup('old-pin'));

            yield* expectBoot(
                {
                    'documents/SQLite/budgie.db': 'original@old-pin',
                    'documents/SQLite/budgie.db.replaced-0': 'original@old-pin',
                    'documents/SQLite/pre-restore.db': 'original@old-pin',
                    'documents/SQLite/import-temp.db': 'imported+wal-rows@old-pin'
                },
                'old-pin'
            );
            expect(yield* readSyncState).toEqual(previousState);
        })
    );

    it.effect('finishes an import killed after the new database was moved in with the rows of its WAL', () =>
        Effect.gen(function* () {
            yield* killOnTransfer('afterTransfer', 'documents/SQLite/import-temp.db', importBackup('backup-pin'));

            yield* expectBoot({ 'documents/SQLite/budgie.db': 'imported+wal-rows@backup-pin' }, 'backup-pin');
            expect(yield* readSyncState).toEqual(importedState);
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

describe('raw key cache', () => {
    const databasePath = 'documents/SQLite/budgie.db';
    const contents = 'a-database-with-salt@old-pin';
    const salt = readFakeSalt(contents).toString('hex');
    const key = deriveRawKeyWithNode('old-pin', readFakeSalt(contents));
    const cachedKey = JSON.stringify({ salt, key });
    const turnedOffKey = JSON.stringify({ salt, key: null });
    const unfinishedSwap = JSON.stringify({ key: 'old-pin', backupName: 'budgie.db.bak', isImport: false });
    const attemptPath = 'documents/SQLite/raw-key-attempt';
    const wrongKey = 'ab'.repeat(32);
    const wrongCachedKey = JSON.stringify({ salt, key: wrongKey });
    const readRecord = (): unknown => JSON.parse(secrets.get(RAW_KEY_ENTRY) ?? 'null');
    const openedKeys = () => vi.mocked(openSqliteClient).mock.calls.map(([, databaseKey]) => databaseKey);
    const writerAndReaders = (databaseKey: string | null) => [databaseKey, databaseKey];
    const expectBootWithPinOnly = (liveContents: string, pin: string) =>
        Effect.gen(function* () {
            vi.mocked(openSqliteClient).mockClear();
            yield* expectBoot({ [databasePath]: liveContents }, pin);
            expect(openedKeys()).toEqual(writerAndReaders(pin));
        });
    const holdCachedKey = (operation: 'read' | 'write' | 'delete') => {
        const held = Promise.withResolvers<void>();
        heldCachedKey.set(operation, held);

        return Effect.andThen(Effect.sync(held.resolve), settle);
    };
    const startBoot = Effect.tap(Effect.forkChild(openAtStartup), () => settle);
    const expectPinChangeAfter = (release: Effect.Effect<void>) =>
        Effect.gen(function* () {
            const changing = yield* Effect.forkChild(persistDatabaseKey('new-pin'));
            yield* settle;
            expect(changing.pollUnsafe()).toBeUndefined();

            yield* release;
            yield* Fiber.join(changing);
            expect(Object.fromEntries(secrets)).toEqual({ user_pin: 'new-pin' });
        });
    const expectPinFallback = Effect.gen(function* () {
        expect(Exit.isSuccess(yield* boot)).toBe(true);
        expect(Object.fromEntries(secrets)).toEqual({ user_pin: 'old-pin', [RAW_KEY_ENTRY]: turnedOffKey });
        expect(databaseFiles()).toEqual({ [databasePath]: contents });
    });

    beforeEach(() => {
        resetStorage();
        resetSecureStore();
        closeWrites.clear();
        nextOpens.length = 0;
        capturedStatements.current = null;
        secrets.set('user_pin', 'old-pin');
        secrets.set(RAW_KEY_ENTRY, cachedKey);
        storage.files.set(databasePath, contents);
        storage.files.set('backup', 'another-database-file@backup-pin');
        vi.mocked(openSqliteClient).mockClear();
    });

    afterEach(() => {
        heldCachedKey.forEach(held => {
            held.resolve();
        });
        heldCachedKey.clear();
    });

    it.effect('opens the writer and the readers with the cached key', () =>
        Effect.gen(function* () {
            expect(Exit.isSuccess(yield* boot)).toBe(true);

            expect(openedKeys()).toEqual(writerAndReaders(`x'${key}${salt}'`));
            expect(secrets.get(RAW_KEY_ENTRY)).toBe(cachedKey);
            expect(databaseFiles()).toEqual({ [databasePath]: contents });
        })
    );

    it.effect.each([
        ['missing', null],
        ['not JSON', 'garbage'],
        ['truncated', JSON.stringify({ salt, key: key.slice(2) })],
        ['not hex', JSON.stringify({ salt, key: `'${key.slice(1)}` })],
        ['for another salt', JSON.stringify({ salt: 'ab'.repeat(16), key })],
        ['rejected before', JSON.stringify({ salt, key: null })],
        ['still being derived', JSON.stringify({ salt, completedRounds: 8000, chain: key + key, accumulator: key })]
    ])('opens with the PIN only when the cached key is %s', ([, record]) =>
        Effect.gen(function* () {
            secrets.delete(RAW_KEY_ENTRY);
            if (record !== null) {
                secrets.set(RAW_KEY_ENTRY, record);
            }

            expect(Exit.isSuccess(yield* boot)).toBe(true);
            expect(openedKeys()).toEqual(writerAndReaders('old-pin'));
        })
    );

    it.effect('falls back to the PIN once when a well-formed cached key is wrong and never tries it again', () =>
        Effect.gen(function* () {
            secrets.set(RAW_KEY_ENTRY, wrongCachedKey);

            expect(Exit.isSuccess(yield* boot)).toBe(true);
            expect(openedKeys()).toEqual([`x'${wrongKey}${salt}'`, ...writerAndReaders('old-pin')]);
            expect(readRecord()).toEqual({ salt, key: null });
            expect(secrets.get('user_pin')).toBe('old-pin');
            expect(databaseFiles()).toEqual({ [databasePath]: contents });

            vi.mocked(openSqliteClient).mockClear();
            expect(Exit.isSuccess(yield* boot)).toBe(true);
            expect(openedKeys()).toEqual(writerAndReaders('old-pin'));
        })
    );

    it.effect('marks the attempt on disk while the cached key is in use', () =>
        Effect.gen(function* () {
            const seen: boolean[] = [];
            nextOpens.push(Effect.sync(() => void seen.push(storage.files.has(attemptPath))).pipe(Effect.andThen(Effect.die('stop here'))));

            yield* boot;

            expect(seen).toEqual([true]);
            expect(storage.files.has(attemptPath)).toBe(false);
        })
    );

    it.effect('turns the cached key off when an earlier launch died while using it', () =>
        Effect.gen(function* () {
            storage.files.set(attemptPath, '');

            yield* expectPinFallback;
            expect(openedKeys()).toEqual(writerAndReaders('old-pin'));
        })
    );

    it.effect('closes the writer and tries the PIN when a reader does not open with the cached key', () =>
        Effect.gen(function* () {
            const events: string[] = [];
            const openWriter = Effect.acquireRelease(inertSqlClient, () => Effect.sync(() => void events.push('writer closed')));
            const failReader = Effect.fail(DatabaseOpenError.make({ cause: 'reader' }));
            const openWithPin = Effect.sync(() => void events.push('PIN tried')).pipe(Effect.andThen(inertSqlClient));
            nextOpens.push(openWriter, failReader, openWithPin);

            yield* expectPinFallback;
            expect(events).toEqual(['writer closed', 'PIN tried']);
            expect(openedKeys().slice(2)).toEqual(writerAndReaders('old-pin'));
        })
    );

    it.effect('tries the PIN when the connections open with the cached key but cannot be configured', () =>
        Effect.gen(function* () {
            const brokenClient = makeInertSqlClient(sql => {
                if (sql.startsWith('PRAGMA journal_mode')) {
                    throw new Error('disk I/O error');
                }
            });
            nextOpens.push(brokenClient);

            yield* expectPinFallback;
            expect(openedKeys().slice(2)).toEqual(writerAndReaders('old-pin'));
        })
    );

    it.effect('opens with the PIN when the cached key cannot be read from the keychain', () =>
        Effect.gen(function* () {
            failures.get = RAW_KEY_ENTRY;

            expect(Exit.isSuccess(yield* boot)).toBe(true);
            expect(openedKeys()).toEqual(writerAndReaders('old-pin'));
        })
    );

    it.effect('waits up to two seconds for the cached key and then opens with the PIN', () =>
        Effect.gen(function* () {
            const release = holdCachedKey('read');
            const booting = yield* startBoot;
            yield* TestClock.adjust('1999 millis');
            expect(booting.pollUnsafe()).toBeUndefined();

            yield* TestClock.adjust('1 millis');
            yield* settle;
            const isReady = booting.pollUnsafe() !== undefined;
            yield* release;

            expect(isReady).toBe(true);
            expect(Exit.isSuccess(yield* Fiber.join(booting))).toBe(true);
            expect(openedKeys()).toEqual(writerAndReaders('old-pin'));
            expect(Object.fromEntries(secrets)).toEqual({ user_pin: 'old-pin', [RAW_KEY_ENTRY]: cachedKey });
        })
    );

    it.effect('uses a cached key that arrives within two seconds', () =>
        Effect.gen(function* () {
            const release = holdCachedKey('read');
            const booting = yield* startBoot;
            yield* TestClock.adjust('1 second');
            yield* release;

            expect(Exit.isSuccess(yield* Fiber.join(booting))).toBe(true);
            expect(openedKeys()).toEqual(writerAndReaders(`x'${key}${salt}'`));
        })
    );

    it.effect('opens nothing and keeps the cached key when startup is cancelled while reading it', () =>
        Effect.gen(function* () {
            const release = holdCachedKey('read');
            yield* Fiber.interrupt(yield* startBoot);
            yield* release;
            yield* TestClock.adjust('10 seconds');

            expect(openSqliteClient).not.toHaveBeenCalled();
            expect(storage.files.has(attemptPath)).toBe(false);
            heldCachedKey.clear();
            expect(Exit.isSuccess(yield* boot)).toBe(true);
            expect(openedKeys()).toEqual(writerAndReaders(`x'${key}${salt}'`));
        })
    );

    it.effect('opens with the PIN while a slow write turns the cached key off, and a PIN change waits for that write', () =>
        Effect.gen(function* () {
            storage.files.set(attemptPath, '');
            const release = holdCachedKey('write');
            const booting = yield* startBoot;

            expect(booting.pollUnsafe()).toBeDefined();
            expect(openedKeys()).toEqual(writerAndReaders('old-pin'));
            expect(storage.files.has(attemptPath)).toBe(true);
            yield* expectPinChangeAfter(release);
            expect(storage.files.has(attemptPath)).toBe(false);
        })
    );

    it.effect('starts a new install while a leftover key is slowly deleted, and a PIN change waits for that deletion', () =>
        Effect.gen(function* () {
            storage.files.clear();
            const release = holdCachedKey('delete');
            const booting = yield* startBoot;

            expect(booting.pollUnsafe()).toBeDefined();
            expect(secrets.has('user_pin')).toBe(false);
            yield* expectPinChangeAfter(release);
        })
    );

    it.effect('opens with the PIN when the file header cannot be read', () =>
        Effect.gen(function* () {
            storage.failOpen = true;

            expect(Exit.isSuccess(yield* boot)).toBe(true);
            expect(openedKeys()).toEqual(writerAndReaders('old-pin'));
        })
    );

    it.effect('never tries a failed key twice, even when turning it off could not be saved', () =>
        Effect.gen(function* () {
            secrets.set(RAW_KEY_ENTRY, wrongCachedKey);
            failures.set = RAW_KEY_ENTRY;

            expect(Exit.isSuccess(yield* boot)).toBe(true);
            expect(openedKeys()).toEqual([`x'${wrongKey}${salt}'`, ...writerAndReaders('old-pin')]);

            vi.mocked(openSqliteClient).mockClear();
            expect(Exit.isSuccess(yield* boot)).toBe(true);
            expect(openedKeys()).toEqual(writerAndReaders('old-pin'));

            failures.set = '';
            yield* expectPinFallback;
        })
    );

    it.effect('stores a new PIN even when the cached key cannot be deleted', () =>
        Effect.gen(function* () {
            failures.delete = RAW_KEY_ENTRY;

            yield* persistDatabaseKey('new-pin');

            expect(secrets.get('user_pin')).toBe('new-pin');
        })
    );

    it.effect('keeps the PIN and the key out of logs and errors when the cached key fails', () =>
        Effect.gen(function* () {
            const lines: string[] = [];
            const recorder = Logger.make(({ message, cause }) => void lines.push(inspect([message, cause], { depth: null })));
            storage.files.set(databasePath, contents.replace('old-pin', 'unknown-pin'));

            const exit = yield* boot.pipe(Effect.provide(Logger.layer([recorder])));

            expect(Exit.isFailure(exit)).toBe(true);
            expect(lines).toHaveLength(1);
            const reported = [...lines, inspect(exit, { depth: null })].join('\n');
            expect(reported).not.toContain(key);
            expect(reported).not.toContain('old-pin');
        })
    );

    it.effect('falls back to the PIN when opening with the cached key crashes', () =>
        Effect.gen(function* () {
            vi.mocked(openSqliteClient).mockImplementationOnce(() => Effect.die('native crash'));

            expect(Exit.isSuccess(yield* boot)).toBe(true);
            expect(openedKeys().slice(1)).toEqual(writerAndReaders('old-pin'));
        })
    );

    it.effect('fails as before, without touching anything, when neither the cached key nor the PIN opens the file', () =>
        Effect.gen(function* () {
            storage.files.set(databasePath, contents.replace('old-pin', 'unknown-pin'));

            expect(Exit.isFailure(yield* boot)).toBe(true);
            expect(openedKeys()).toEqual([`x'${key}${salt}'`, 'old-pin']);
            expect(Object.fromEntries(secrets)).toEqual({ user_pin: 'old-pin', [RAW_KEY_ENTRY]: turnedOffKey });
            expect(databaseFiles()).toEqual({ [databasePath]: contents.replace('old-pin', 'unknown-pin') });
        })
    );

    it.effect('ignores a cached key when no PIN is stored', () =>
        Effect.gen(function* () {
            secrets.delete('user_pin');
            storage.files.set(databasePath, 'a-database-with-salt');

            expect(Exit.isSuccess(yield* boot)).toBe(true);
            expect(openedKeys()).toEqual(writerAndReaders(null));
        })
    );

    it.effect('finishes an interrupted file swap with its own key before the cached key is used', () =>
        Effect.gen(function* () {
            storage.files.set('documents/SQLite/budgie.db.bak', 'the-previous-database-file@previous-pin');
            secrets.set('user_pin', 'previous-pin');
            secrets.set('database_swap', unfinishedSwap);

            expect(Exit.isSuccess(yield* boot)).toBe(true);
            expect(openedKeys()).toEqual(writerAndReaders('old-pin'));
            expect(Object.fromEntries(secrets)).toEqual({ user_pin: 'old-pin' });
            expect(databaseFiles()).toEqual({ [databasePath]: contents });
        })
    );

    it.effect('drops the cached key left in the keychain by an earlier install', () =>
        Effect.gen(function* () {
            storage.files.clear();

            expect(Exit.isSuccess(yield* boot)).toBe(true);
            expect(secrets.size).toBe(0);
        })
    );

    it.effect.each(['new-pin', null])('drops the cached key when the PIN becomes %s', nextPin =>
        Effect.gen(function* () {
            yield* persistDatabaseKey(nextPin);

            expect(secrets.has(RAW_KEY_ENTRY)).toBe(false);
        })
    );

    it.effect('opens the rekeyed file with the new PIN after a PIN change', () =>
        Effect.gen(function* () {
            closeWrites.set('documents/SQLite/auth-migration.db', 'rekeyed@new-pin');

            expect(Exit.isSuccess(yield* changePin(persistDatabaseKey('new-pin')))).toBe(true);
            expect(secrets.has(RAW_KEY_ENTRY)).toBe(false);

            yield* expectBootWithPinOnly('rekeyed@new-pin', 'new-pin');
        })
    );

    it.effect('opens the old file with the old PIN after a PIN change rolls back', () =>
        Effect.gen(function* () {
            const failAfterCommit = persistDatabaseKey('new-pin').pipe(Effect.andThen(Effect.die('after commit')));

            expect(Exit.isFailure(yield* changePin(failAfterCommit))).toBe(true);

            yield* expectBootWithPinOnly(contents, 'old-pin');
        })
    );

    it.effect('ignores the cached key when a PIN change was killed before the new PIN was stored', () =>
        Effect.gen(function* () {
            yield* killBeforeStoringPin;
            expect(secrets.get(RAW_KEY_ENTRY)).toBe(cachedKey);

            yield* expectBootWithPinOnly('rekeyed@new-pin', 'new-pin');
        })
    );

    it.effect('ignores the cached key after a backup with another PIN is imported', () =>
        Effect.gen(function* () {
            expect(Exit.isSuccess(yield* importBackup('backup-pin'))).toBe(true);
            expect(secrets.has(RAW_KEY_ENTRY)).toBe(false);

            yield* expectBootWithPinOnly('another-database-file@backup-pin', 'backup-pin');
        })
    );

    it.effect('ignores the cached key after the file is replaced without a PIN change', () =>
        Effect.gen(function* () {
            storage.files.set(databasePath, 'a-picked-backup-file@old-pin');

            expect(Exit.isSuccess(yield* boot)).toBe(true);
            expect(openedKeys()).toEqual(writerAndReaders('old-pin'));
        })
    );

    it.effect('drops the cached key when an unopenable database is set aside', () =>
        Effect.gen(function* () {
            yield* setAsideUnopenableDatabase.pipe(Effect.provide(importDependenciesLayer));

            expect(secrets.size).toBe(0);
        })
    );
});
