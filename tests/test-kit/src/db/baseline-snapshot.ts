import { createHash } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { DatabaseMigrationService } from '@app/@generic/drizzle/service/database-migration.service';
import { Db } from '@budgie/contracts';
import * as Clock from 'effect/Clock';
import * as Effect from 'effect/Effect';
import * as Reactivity from 'effect/reactivity/Reactivity';

import { getErrorMessage, isDefined, isPositiveNumber } from '@rnw-community/shared';

import { makeInMemoryTestSqliteClient } from './make-in-memory-test-sqlite-client';
import { makeTestDatabase } from './make-test-database';

import type { BaselineSnapshotInterface } from './interface/baseline-snapshot.interface';
import type * as Client from 'effect/sql/SqlClient';

const WORKSPACE_ROOT = resolve(import.meta.dirname, '../../../..');
const DRIZZLE_DIRECTORY = resolve(WORKSPACE_ROOT, 'packages/app/drizzle');
const BASELINE_CACHE_DIRECTORY = resolve(WORKSPACE_ROOT, 'node_modules/.cache/budgie-test-baseline');
const HASH_PREFIX_LENGTH = 16;
const LOCK_POLL_MS = 50;
const LOCK_STALE_MS = 30_000;

let baselineSnapshotCache: BaselineSnapshotInterface | null = null;
let cachedSnapshotPath: string | null = null;

const supportsInMemoryDeserialize = (): boolean => typeof DatabaseSync.prototype.deserialize === 'function';

const computeMigrationHash = (): string => {
    const hash = createHash('sha256');

    hash.update(readFileSync(join(DRIZZLE_DIRECTORY, 'latest-migration.json')));
    hash.update(readFileSync(join(DRIZZLE_DIRECTORY, 'migrations.js')));

    const directories = readdirSync(DRIZZLE_DIRECTORY, { withFileTypes: true })
        .filter(entry => entry.isDirectory())
        .map(entry => entry.name)
        .sort();

    for (const directoryName of directories) {
        const migrationSqlPath = join(DRIZZLE_DIRECTORY, directoryName, 'migration.sql');

        if (existsSync(migrationSqlPath)) {
            hash.update(directoryName);
            hash.update(readFileSync(migrationSqlPath));
        }
    }

    return hash.digest('hex').slice(0, HASH_PREFIX_LENGTH);
};

const getBaselineSnapshotPath = (): string => {
    if (!isDefined(cachedSnapshotPath)) {
        cachedSnapshotPath = join(BASELINE_CACHE_DIRECTORY, `baseline-${computeMigrationHash()}.sqlite`);
    }

    return cachedSnapshotPath;
};

const readPersistedBuffer = (snapshotPath: string) =>
    Effect.try({
        try: () => readFileSync(snapshotPath),
        catch: () => null
    }).pipe(Effect.orElseSucceed(() => null));

const readPersistedSize = (snapshotPath: string) =>
    Effect.try({
        try: () => statSync(snapshotPath).size,
        catch: () => null
    }).pipe(Effect.orElseSucceed(() => null));

const readPersistedBaselineSnapshot = (snapshotPath: string): Effect.Effect<BaselineSnapshotInterface | null> =>
    Effect.gen(function* () {
        if (supportsInMemoryDeserialize()) {
            const buffer = yield* readPersistedBuffer(snapshotPath);

            if (isDefined(buffer) && isPositiveNumber(buffer.byteLength)) {
                return { path: snapshotPath, buffer };
            }

            return null;
        }

        const size = yield* readPersistedSize(snapshotPath);

        if (isDefined(size) && isPositiveNumber(size)) {
            return { path: snapshotPath, buffer: null };
        }

        return null;
    });

const writeBaselineSnapshotFile = (client: Client.SqlClient, snapshotPath: string) => {
    const tempPath = `${snapshotPath}.${process.pid}.${Date.now()}.tmp`;

    return Effect.try({ try: () => void mkdirSync(dirname(snapshotPath), { recursive: true }), catch: getErrorMessage }).pipe(
        Effect.andThen(client.unsafe(`VACUUM INTO '${tempPath.replaceAll("'", "''")}'`)),
        Effect.andThen(Effect.try({ try: () => void renameSync(tempPath, snapshotPath), catch: getErrorMessage })),
        Effect.catch(cause =>
            Effect.sync(() => {
                rmSync(tempPath, { force: true });
            }).pipe(
                Effect.andThen(readPersistedSize(snapshotPath)),
                Effect.flatMap(size =>
                    isDefined(size) && isPositiveNumber(size) ? Effect.void : Effect.die(new Error(getErrorMessage(cause)))
                )
            )
        )
    );
};

const buildAndPersistBaselineSnapshot = (snapshotPath: string) =>
    Effect.scoped(
        Effect.gen(function* () {
            const client = yield* makeInMemoryTestSqliteClient();
            const database = yield* makeTestDatabase(client);
            const migrationService = yield* DatabaseMigrationService.make;

            yield* migrationService.migrate().pipe(Effect.provideService(Db, database));

            yield* writeBaselineSnapshotFile(client, snapshotPath);
        }).pipe(Effect.provide(Reactivity.layer), Effect.orDie)
    );

const tryAcquireBuildLock = (lockPath: string): boolean => {
    try {
        mkdirSync(dirname(lockPath), { recursive: true });
        const fileDescriptor = openSync(lockPath, 'wx');

        closeSync(fileDescriptor);

        return true;
    } catch {
        return false;
    }
};

const isLockStale = (lockPath: string): boolean => {
    try {
        return Date.now() - statSync(lockPath).mtimeMs > LOCK_STALE_MS;
    } catch {
        return true;
    }
};

const ensurePersistedBaselineSnapshot = (snapshotPath: string): Effect.Effect<BaselineSnapshotInterface> =>
    Effect.gen(function* () {
        const lockPath = `${snapshotPath}.lock`;
        const deadline = Date.now() + LOCK_STALE_MS;

        while (Date.now() < deadline) {
            const existing = yield* readPersistedBaselineSnapshot(snapshotPath);

            if (isDefined(existing)) {
                return existing;
            }

            if (tryAcquireBuildLock(lockPath)) {
                return yield* Effect.ensuring(
                    Effect.gen(function* () {
                        const doubleChecked = yield* readPersistedBaselineSnapshot(snapshotPath);

                        if (isDefined(doubleChecked)) {
                            return doubleChecked;
                        }

                        yield* buildAndPersistBaselineSnapshot(snapshotPath);

                        const written = yield* readPersistedBaselineSnapshot(snapshotPath);

                        if (!isDefined(written)) {
                            return yield* Effect.die(new Error(`Expected baseline snapshot at ${snapshotPath}`));
                        }

                        return written;
                    }),
                    Effect.sync(() => {
                        rmSync(lockPath, { force: true });
                    })
                );
            }

            if (isLockStale(lockPath)) {
                rmSync(lockPath, { force: true });
            } else {
                yield* Effect.sleep(`${LOCK_POLL_MS} millis`).pipe(Effect.provideService(Clock.Clock, Clock.Clock.defaultValue()));
            }
        }

        const existingAfterWait = yield* readPersistedBaselineSnapshot(snapshotPath);

        if (isDefined(existingAfterWait)) {
            return existingAfterWait;
        }

        yield* buildAndPersistBaselineSnapshot(snapshotPath);

        const writtenAfterFallback = yield* readPersistedBaselineSnapshot(snapshotPath);

        if (!isDefined(writtenAfterFallback)) {
            return yield* Effect.die(new Error(`Expected baseline snapshot at ${snapshotPath}`));
        }

        return writtenAfterFallback;
    });

export const getBaselineSnapshot: Effect.Effect<BaselineSnapshotInterface> = Effect.gen(function* () {
    if (isDefined(baselineSnapshotCache)) {
        return baselineSnapshotCache;
    }

    const snapshotPath = getBaselineSnapshotPath();
    const persistedSnapshot = yield* readPersistedBaselineSnapshot(snapshotPath);

    if (isDefined(persistedSnapshot)) {
        baselineSnapshotCache = persistedSnapshot;

        return persistedSnapshot;
    }

    const resolvedSnapshot = yield* ensurePersistedBaselineSnapshot(snapshotPath);

    baselineSnapshotCache = resolvedSnapshot;

    return resolvedSnapshot;
});
