import { beforeEach, vi } from 'bun:test';
import { lstatSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { Db, makeEffectSqliteClientDatabase } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import { formatToMillis } from 'drizzle-orm/migrator.utils';
import { withReplicas } from 'drizzle-orm/sqlite-core/effect';
import * as Effect from 'effect/Effect';
import { identity } from 'effect/Function';
import * as Layer from 'effect/Layer';
import * as Reactivity from 'effect/reactivity/Reactivity';
import * as Semaphore from 'effect/Semaphore';
import * as SqlClient from 'effect/sql/SqlClient';
import { SqlError, classifySqliteError } from 'effect/sql/SqlError';
import * as Statement from 'effect/sql/Statement';
import * as Stream from 'effect/Stream';

import { isDefined, isNotEmptyArray, isNumber, isString } from '@rnw-community/shared';

import latestMigration from '../drizzle/latest-migration.json';
import { DatabaseMigrationService } from '../src/@generic/drizzle/service/database-migration.service';

import type { Connection } from 'effect/sql/SqlConnection';
import type { SQLInputValue } from 'node:sqlite';

const migrationLoader = vi.hoisted(() => ({ count: 0 }));

vi.mock('../drizzle/migrations', () => ({
    default: {
        get migrations() {
            migrationLoader.count += 1;

            return {
                '20261001084501_baseline': () => ['CREATE TABLE IF NOT EXISTS sample_items (id INTEGER PRIMARY KEY)'],
                '20261210005147_perf_query_indexes': () => ['CREATE INDEX IF NOT EXISTS sample_items_idx ON sample_items (id)']
            };
        }
    }
}));

const isBindableParam = (value: unknown): value is SQLInputValue =>
    value === null || isNumber(value) || typeof value === 'bigint' || isString(value) || ArrayBuffer.isView(value);

const makeMemoryDbLayer = (seed?: (sqlite: DatabaseSync) => void, failWith?: SqlError) =>
    Layer.effect(
        Db,
        Effect.gen(function* () {
            const sqlite = new DatabaseSync(':memory:');
            seed?.(sqlite);
            const runSql = (sql: string, params: ReadonlyArray<unknown> = []) =>
                isDefined(failWith)
                    ? Effect.fail(failWith)
                    : Effect.try({
                          try: () => {
                              const stmt = sqlite.prepare(sql);
                              const bindable = params.filter(isBindableParam);

                              if (isNotEmptyArray(stmt.columns())) {
                                  return stmt.all(...bindable);
                              }
                              stmt.run(...bindable);

                              return [];
                          },
                          catch: cause =>
                              SqlError.make({
                                  reason: classifySqliteError(cause, { message: 'Failed to execute statement', operation: 'execute' })
                              })
                      });
            const conn: Connection = {
                execute: (sql, params) => runSql(sql, params),
                executeRaw: (sql, params) => runSql(sql, params),
                executeStream: () => Stream.empty,
                executeValues: () => Effect.succeed([]),
                executeValuesUnprepared: () => Effect.succeed([]),
                executeUnprepared: (sql, params) => runSql(sql, params)
            };
            const acquirers = SqlClient.makeSqliteAcquirers({ connection: Effect.succeed(conn), semaphore: yield* Semaphore.make(1) });
            const client = yield* SqlClient.make({
                ...acquirers,
                compiler: Statement.makeCompilerSqlite(),
                driver: 'node-memory',
                spanAttributes: []
            });
            const database = yield* makeEffectSqliteClientDatabase(client, { runQuery: identity });

            return withReplicas(database, [database]);
        })
    ).pipe(Layer.provide(Reactivity.layer));

describe('DatabaseMigrationService', () => {
    beforeEach(() => {
        migrationLoader.count = 0;
    });

    it('keeps latest-migration.json synchronized with drizzle/migrations.js', () => {
        const drizzleRoot = join(import.meta.dirname, '../drizzle');
        const names = readdirSync(drizzleRoot, { withFileTypes: true })
            .filter(
                entry =>
                    entry.isDirectory() && lstatSync(join(drizzleRoot, entry.name, 'migration.sql'), { throwIfNoEntry: false })?.isFile()
            )
            .map(entry => entry.name)
            .sort();
        const source = readFileSync(join(drizzleRoot, 'migrations.js'), 'utf8').replaceAll(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/gu, ' ');
        const imports = Array.from(source.matchAll(/\bimport\s+([\w$]+)\s+from\s+['"]\.\/([^/'"]+)\/migration\.sql['"]/gu));
        const foldersByAlias = new Map(imports.map(([, alias, folder]) => [alias, folder] as const));
        const migrations = /\bmigrations\s*:\s*\{([^}]*)\}/u.exec(source)?.[1] ?? '';
        const registrations = Array.from(migrations.matchAll(/['"]([^'"]+)['"]\s*:\s*([\w$]+)/gu));
        const expectedName = names.at(-1) ?? '';

        expect(imports).toHaveLength(names.length);
        expect([...foldersByAlias.values()].sort()).toEqual(names);
        expect(registrations.map(([, name, alias]) => [name, foldersByAlias.get(alias)])).toEqual(names.map(name => [name, name]));

        let previousTimestamp = 0;
        for (const name of names) {
            expect(name).toMatch(/^\d{14}_.+/u);
            const timestamp = formatToMillis(name.slice(0, 14));

            expect(new Date(timestamp).toISOString().replaceAll(/\D/gu, '').slice(0, 14)).toBe(name.slice(0, 14));
            expect(timestamp).toBeGreaterThan(previousTimestamp);
            previousTimestamp = timestamp;
        }

        expect(latestMigration.name).toBe(expectedName);
        expect(latestMigration.createdAt).toBe(formatToMillis(expectedName.slice(0, 14)));
        expect(latestMigration.names).toEqual(names);
    });

    const seedAppliedMigrations = (sqlite: DatabaseSync, names: readonly string[]) => {
        sqlite.exec(
            'CREATE TABLE __drizzle_migrations (id INTEGER PRIMARY KEY, hash text NOT NULL, created_at numeric, name text, applied_at TEXT)'
        );
        const insert = sqlite.prepare(
            "INSERT INTO __drizzle_migrations (hash, created_at, name, applied_at) VALUES ('', ?, ?, '2026-12-10T00:00:00.000Z')"
        );

        for (const name of names) {
            insert.run(formatToMillis(name.slice(0, 14)), name);
        }
    };

    const migrateAndAssertLoads = (expectedLoads: number) =>
        Effect.gen(function* () {
            const service = yield* DatabaseMigrationService.make;

            expect(migrationLoader.count).toBe(0);
            yield* service.migrate();
            expect(migrationLoader.count).toBe(expectedLoads);
        });

    it.effect('skips loading bundled migrations when all migration names are present in database', () =>
        migrateAndAssertLoads(0).pipe(
            Effect.provide(
                makeMemoryDbLayer(sqlite => {
                    seedAppliedMigrations(sqlite, latestMigration.names);
                })
            )
        )
    );

    it.effect('loads and executes bundled migrations when an older migration name is missing despite latest timestamp present', () =>
        migrateAndAssertLoads(1).pipe(
            Effect.andThen(Db),
            Effect.flatMap(
                db => db.$client<{ readonly name: string }>`SELECT name FROM __drizzle_migrations WHERE name = '20261001084501_baseline'`
            ),
            Effect.tap(applied =>
                Effect.sync(() => {
                    expect(applied.map(row => row.name)).toEqual(['20261001084501_baseline']);
                })
            ),
            Effect.provide(
                makeMemoryDbLayer(sqlite => {
                    seedAppliedMigrations(
                        sqlite,
                        latestMigration.names.filter(name => name !== '20261001084501_baseline')
                    );
                })
            )
        )
    );

    it.effect('loads bundled migrations dynamically on a fresh database', () =>
        migrateAndAssertLoads(1).pipe(
            Effect.andThen(Db),
            Effect.flatMap(db => db.$client<{ readonly name: string }>`SELECT name FROM __drizzle_migrations ORDER BY created_at ASC`),
            Effect.tap(applied =>
                Effect.sync(() => {
                    expect(applied.map(row => row.name)).toEqual(['20261001084501_baseline', '20261210005147_perf_query_indexes']);
                })
            ),
            Effect.provide(makeMemoryDbLayer())
        )
    );

    it.effect('falls back to baseline migration on a legacy database without the name column', () =>
        migrateAndAssertLoads(1).pipe(
            Effect.andThen(Db),
            Effect.flatMap(
                db =>
                    db.$client<{
                        readonly name: string | null;
                    }>`SELECT name FROM __drizzle_migrations WHERE name IS NOT NULL ORDER BY created_at ASC`
            ),
            Effect.tap(applied =>
                Effect.sync(() => {
                    expect(applied.map(row => row.name)).toEqual(['20261001084501_baseline', '20261210005147_perf_query_indexes']);
                })
            ),
            Effect.provide(
                makeMemoryDbLayer(sqlite => {
                    sqlite.exec('CREATE TABLE sample_items (id INTEGER PRIMARY KEY)');
                    sqlite.exec('CREATE TABLE __drizzle_migrations (id INTEGER PRIMARY KEY, hash text NOT NULL, created_at numeric)');
                    sqlite.exec("INSERT INTO __drizzle_migrations (hash, created_at) VALUES ('legacy', 1790707597573)");
                })
            )
        )
    );

    it.effect('propagates unexpected SqlError instead of falling back to bundled migrations', () => {
        const diskError = SqlError.make({
            reason: classifySqliteError(new Error('disk I/O error'), { message: 'Failed to execute statement', operation: 'execute' })
        });

        return Effect.gen(function* () {
            const service = yield* DatabaseMigrationService.make;
            const error = yield* Effect.flip(service.migrate());

            expect(error).toBe(diskError);
            expect(migrationLoader.count).toBe(0);
        }).pipe(Effect.provide(makeMemoryDbLayer(undefined, diskError)));
    });
});
