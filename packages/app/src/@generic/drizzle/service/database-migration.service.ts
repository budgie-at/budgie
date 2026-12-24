import { Db } from '@budgie/contracts';
import { formatToMillis } from 'drizzle-orm/migrator.utils';
import { migrate } from 'drizzle-orm/sqlite-core/effect';
import * as Context from 'effect/Context';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Ref from 'effect/Ref';
import * as Semaphore from 'effect/Semaphore';

import { getErrorMessage, isDefined, isNotEmptyArray, isNotEmptyString, isString } from '@rnw-community/shared';

import latestMigration from '../../../../drizzle/latest-migration.json';
import { DatabaseOpenError } from '../error/database-open.error';
import { isSupportedMigrationCreatedAt } from '../utils/is-supported-migration-created-at.util';
import { readLastMigrationCreatedAt } from '../utils/read-last-migration-created-at.util';

import type { DB } from '@budgie/contracts';
import type { MigrationMeta } from 'drizzle-orm/migrator';
import type * as SqlClient from 'effect/sql/SqlClient';
import type { SqlError } from 'effect/sql/SqlError';

export class DatabaseMigrationService extends Context.Service<DatabaseMigrationService>()('@budgie/app/DatabaseMigrationService', {
    make: Effect.gen(function* () {
        const migrationSemaphore = yield* Semaphore.make(1);
        const isMigrated = yield* Ref.make(false);

        const isMissingMigrationSchemaError = (error: SqlError) => {
            const { cause } = error.reason;

            return /no such (?:table|column)/iu.test(`${isString(cause) ? cause : getErrorMessage(cause)} ${getErrorMessage(error)}`);
        };

        const readAppliedMigrationNames = (client: SqlClient.SqlClient, runQuery: DB['$runQuery']) =>
            runQuery(client<{ readonly name: string | null }>`SELECT name FROM __drizzle_migrations`).pipe(
                Effect.map(rows => new Set(rows.map(row => row.name).filter(isNotEmptyString))),
                Effect.catchIf(isMissingMigrationSchemaError, () => Effect.succeed(null))
            );

        const loadLocalMigrations = Effect.fn('DatabaseMigrationService.loadLocalMigrations')(function* () {
            const { default: bundledMigrations } = yield* Effect.promise(() => import('../../../../drizzle/migrations'));
            const migrations: Readonly<Record<string, () => string[]>> = bundledMigrations.migrations;

            return Object.keys(migrations)
                .sort()
                .map((name): MigrationMeta => ({
                    name,
                    get sql() {
                        return migrations[name]();
                    },
                    bps: true,
                    folderMillis: formatToMillis(name.slice(0, 14)),
                    hash: ''
                }));
        });

        const recordBaselineOnLatestLegacyDatabase = Effect.fn('DatabaseMigrationService.recordBaselineOnLatestLegacyDatabase')(function* (
            client: SqlClient.SqlClient,
            lastCreatedAt: number | null,
            baselineMigration: MigrationMeta
        ) {
            if (!isDefined(lastCreatedAt) || lastCreatedAt >= baselineMigration.folderMillis) {
                return;
            }

            if (!isSupportedMigrationCreatedAt(lastCreatedAt)) {
                return yield* DatabaseOpenError.make({ cause: 'The database predates the migration baseline' });
            }

            const migrationsTable = client('__drizzle_migrations');

            yield* client.withTransaction(
                Effect.gen(function* () {
                    const now = yield* DateTime.now;
                    const appliedAt = DateTime.formatIso(now);

                    yield* client`ALTER TABLE ${migrationsTable} ADD COLUMN name text`;
                    yield* client`ALTER TABLE ${migrationsTable} ADD COLUMN applied_at TEXT`;
                    yield* client`INSERT INTO ${migrationsTable} (hash, created_at, name, applied_at) VALUES (${baselineMigration.hash}, ${baselineMigration.folderMillis}, ${baselineMigration.name}, ${appliedAt})`;
                })
            );
        });

        return {
            migrate: Effect.fn('DatabaseMigrationService.migrate')(function* () {
                yield* migrationSemaphore.withPermit(
                    Effect.gen(function* () {
                        if (yield* Ref.get(isMigrated)) {
                            return;
                        }

                        const db = yield* Db;
                        const [replica] = db.$replicas;
                        const appliedNames = yield* readAppliedMigrationNames(db.$client, replica.$runQuery);

                        if (
                            isDefined(appliedNames) &&
                            isNotEmptyArray(latestMigration.names) &&
                            latestMigration.names.every(name => appliedNames.has(name))
                        ) {
                            yield* Ref.set(isMigrated, true);

                            return;
                        }

                        const lastCreatedAt = yield* readLastMigrationCreatedAt(db.$client);
                        const localMigrations = yield* loadLocalMigrations();
                        const [baselineMigration] = localMigrations;

                        yield* recordBaselineOnLatestLegacyDatabase(db.$client, lastCreatedAt, baselineMigration);
                        yield* migrate(localMigrations, db.$primary._.session);
                        yield* Ref.set(isMigrated, true);
                    })
                );
            })
        };
    })
}) {
    static readonly layer = Layer.effect(DatabaseMigrationService, DatabaseMigrationService.make);
}
