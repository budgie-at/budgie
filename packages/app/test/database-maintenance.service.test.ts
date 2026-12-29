import { vi } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { Db, makeEffectSqliteClientDatabase, SyncRecordRepository } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import { withReplicas } from 'drizzle-orm/sqlite-core/effect';
import * as Context from 'effect/Context';
import * as Deferred from 'effect/Deferred';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Fiber from 'effect/Fiber';
import { identity } from 'effect/Function';
import * as FetchHttpClient from 'effect/http/FetchHttpClient';
import * as Layer from 'effect/Layer';
import * as Queue from 'effect/Queue';
import * as Reactivity from 'effect/reactivity/Reactivity';
import * as Stream from 'effect/Stream';
import * as TestClock from 'effect/testing/TestClock';

import { DatabaseMaintenanceService } from '../src/@generic/drizzle/service/database-maintenance.service';
import { Workload } from '../src/@generic/service/workload.service';

import { inertDbLayer } from './fixture/inert-db-layer';
import { makeInertSqlClient } from './fixture/inert-sql-client';
import { makeRecordingDatabase } from './fixture/make-recording-database';

vi.mock('@effect/sql-sqlite-react-native/SqliteClient', async () => ({ withAsyncQuery: (await import('effect/Function')).identity }));

const packWith = (packStoredChunk: (afterRowId: number) => Effect.Effect<number | null>) =>
    Effect.flatMap(DatabaseMaintenanceService.make, service => service.packSyncRecords()).pipe(
        Effect.provide(Layer.mock(SyncRecordRepository)({ packStoredChunk }))
    );

const testLayer = Workload.layer.pipe(Layer.provideMerge(Layer.mergeAll(inertDbLayer, FetchHttpClient.layer)));

describe('DatabaseMaintenanceService.packSyncRecords', () => {
    it.layer(testLayer, { excludeTestServices: true })('in the work lane', it => {
        it.effect('continues after the last packed row until none is left', () =>
            Effect.gen(function* () {
                const cursors: number[] = [];

                yield* packWith(afterRowId =>
                    Effect.sync(() => {
                        cursors.push(afterRowId);

                        return afterRowId < 20 ? afterRowId + 10 : null;
                    })
                );

                expect(cursors).toEqual([0, 10, 20]);
            })
        );

        it.effect('resumes a queued batch that going to the background cancelled', () =>
            Effect.gen(function* () {
                const workload = yield* Workload;
                const isReleased = yield* Deferred.make<void>();
                const cursors: number[] = [];

                yield* Effect.forkChild(workload.run(Deferred.await(isReleased)));
                yield* Effect.sleep(5);

                const packing = yield* Effect.forkChild(
                    packWith(afterRowId =>
                        Effect.sync(() => {
                            cursors.push(afterRowId);

                            return null;
                        })
                    )
                );

                yield* Effect.sleep(5);
                yield* workload.interruptBackground;
                yield* Deferred.succeed(isReleased, void 0);
                yield* Effect.sleep(20);
                expect(cursors).toEqual([]);

                yield* workload.run(Effect.void);
                yield* Fiber.join(packing);
                expect(cursors).toEqual([0]);
            })
        );

        it.effect('lets user work in between batches and pauses while the lane is blocked', () =>
            Effect.gen(function* () {
                const workload = yield* Workload;
                let packed = 0;

                yield* Effect.forkChild(
                    packWith(afterRowId =>
                        Effect.sleep(5).pipe(
                            Effect.map(() => {
                                packed += 1;

                                return afterRowId + 10;
                            })
                        )
                    )
                );
                yield* Effect.sleep(20);
                expect(yield* workload.runUser(Effect.succeed('imported'))).toBe('imported');

                yield* workload.block;
                yield* workload.awaitForegroundIdle;
                const packedWhenBlocked = packed;

                yield* Effect.sleep(50);
                expect(packed).toBe(packedWhenBlocked);

                yield* workload.unblock;
                yield* workload.run(Effect.void);
                yield* Effect.sleep(50);
                expect(packed).toBeGreaterThan(packedWhenBlocked);
            })
        );
    });
});

const REFRESH_STATEMENTS = ['PRAGMA optimize', 'PRAGMA writable_schema = RESET'];

const openDatabaseFile = Effect.acquireRelease(
    Effect.sync(() => {
        const directory = mkdtempSync(join(tmpdir(), 'budgie-maintenance-'));
        const open = (): DatabaseSync => new DatabaseSync(join(directory, 'budgie.db'));

        return { directory, writer: open(), readers: [open(), open()] };
    }),
    ({ directory, writer, readers }) =>
        Effect.sync(() => {
            [writer, ...readers].forEach(connection => {
                connection.close();
            });
            rmSync(directory, { recursive: true, force: true });
        })
);

const makeDatabase = (onStatement: (sql: string) => ReadonlyArray<unknown>) =>
    Effect.flatMap(makeInertSqlClient(onStatement), client => makeEffectSqliteClientDatabase(client, { runQuery: identity }));

const readPlan = (connection: DatabaseSync): string =>
    JSON.stringify(connection.prepare('EXPLAIN QUERY PLAN SELECT * FROM payments WHERE account = 1 AND category = 1').all());

const setupPayments = Effect.gen(function* () {
    const { directory, writer, readers } = yield* openDatabaseFile;

    writer.exec(`
        PRAGMA journal_mode = WAL;
        CREATE TABLE payments (account INTEGER, category INTEGER);
        CREATE INDEX payments_category_idx ON payments (category);
        CREATE INDEX payments_account_idx ON payments (account);
        CREATE TABLE comment_embedding_vec_rowids (id INTEGER);
        CREATE TABLE comment_embedding_vec_chunks (id INTEGER);
        CREATE TABLE merchant_embedding_vec_rowids (id INTEGER);
        CREATE TABLE merchant_embedding_vec_chunks (id INTEGER);
        CREATE TABLE removed (content BLOB);
        INSERT INTO removed VALUES (zeroblob(6000000));
        DROP TABLE removed;
        ANALYZE sqlite_schema;
        INSERT INTO sqlite_stat1 VALUES
            ('payments', 'payments_account_idx', '1000 1000'),
            ('payments', 'payments_category_idx', '1000 1');
    `);
    readers.forEach(reader => {
        reader.exec('PRAGMA query_only = 1');
        expect(readPlan(reader)).toContain('payments_category_idx');
    });
    writer.exec(`
        DELETE FROM sqlite_stat1 WHERE idx = 'payments_account_idx';
        WITH RECURSIVE sequence(id) AS (SELECT 1 UNION ALL SELECT id + 1 FROM sequence WHERE id < 5000)
        INSERT INTO payments SELECT id, 1 FROM sequence;
        ANALYZE sqlite_schema;
    `);

    return { directory, writer, readers };
}).pipe(Effect.orDie);

const compact = Effect.flatMap(DatabaseMaintenanceService.make, service => service.compact()).pipe(
    Effect.provide(Layer.mock(SyncRecordRepository)({}))
);

const provideConnections = Effect.fnUntraced(function* (
    writer: DatabaseSync,
    readers: readonly DatabaseSync[],
    failingStatement?: string,
    failingConnection = writer
) {
    const connect = (connection: DatabaseSync) =>
        makeDatabase(sql => {
            if (connection === failingConnection && sql === failingStatement) {
                throw new Error(`${sql} failed`);
            }

            return connection.prepare(sql).all();
        });
    const primary = yield* connect(writer);
    const [readerPrimary, readerSecondary] = yield* Effect.forEach(readers, connect);

    return Layer.succeed(Db, withReplicas(primary, [readerPrimary, readerSecondary]));
}, Effect.provide(Reactivity.layer));

describe('DatabaseMaintenanceService.compact', () => {
    it.layer(testLayer)('with open readers', it => {
        it.effect('gives every open reader the refreshed statistics and keeps it read-only', () =>
            Effect.gen(function* () {
                const { writer, readers } = yield* setupPayments;

                yield* compact.pipe(Effect.provide(yield* provideConnections(writer, readers)));

                readers.forEach(reader => {
                    expect(readPlan(reader)).toContain('payments_account_idx');
                    expect(() => {
                        reader.exec('DELETE FROM payments');
                    }).toThrow('readonly');
                });
            })
        );

        it.effect('refreshes statistics even when the vacuum fails', () =>
            Effect.gen(function* () {
                const { writer, readers } = yield* setupPayments;
                const exit = yield* compact.pipe(Effect.provide(yield* provideConnections(writer, readers, 'VACUUM')), Effect.exit);

                expect(Exit.isFailure(exit)).toBe(true);
                readers.forEach(reader => {
                    expect(readPlan(reader)).toContain('payments_account_idx');
                });
            })
        );

        it.effect.each([0, 1])('refreshes the other reader when reader %d fails', failingIndex =>
            Effect.gen(function* () {
                const { writer, readers } = yield* setupPayments;

                yield* compact.pipe(
                    Effect.provide(yield* provideConnections(writer, readers, 'PRAGMA writable_schema = RESET', readers[failingIndex]))
                );

                expect(readPlan(readers[failingIndex])).toContain('payments_category_idx');
                expect(readPlan(readers[1 - failingIndex])).toContain('payments_account_idx');
            })
        );

        it.effect('still vacuums when refreshing statistics fails', () =>
            Effect.gen(function* () {
                const { writer, readers } = yield* setupPayments;

                yield* compact.pipe(Effect.provide(yield* provideConnections(writer, readers, 'PRAGMA optimize')));

                expect(writer.prepare('PRAGMA freelist_count').get()).toEqual({ freelist_count: 0 });
            })
        );
    });
});

const makeNamedConnections = Effect.fnUntraced(function* (isClosedAfterOptimize: boolean) {
    const statements: string[] = [];
    const [primary, firstReader, secondReader] = yield* Effect.forEach(['writer', 'first reader', 'second reader'], name =>
        makeDatabase(sql => {
            statements.push(`${name}: ${sql}`);

            if (isClosedAfterOptimize && sql !== 'PRAGMA optimize') {
                throw new Error('database is closed');
            }

            return [];
        })
    );

    return { statements, firstReader, layer: Layer.succeed(Db, withReplicas(primary, [firstReader, secondReader])) };
});

const startRefreshing = Effect.fnUntraced(function* (databaseLayer: Layer.Layer<Db>) {
    const changes = yield* Queue.unbounded<ReadonlyArray<string>>();
    const context = yield* Layer.build(Workload.layer.pipe(Layer.provideMerge(Layer.merge(databaseLayer, FetchHttpClient.layer))));

    yield* Effect.forkChild(
        Effect.flatMap(DatabaseMaintenanceService.make, service => service.refreshStatisticsAfter(Stream.fromQueue(changes))).pipe(
            Effect.provide(context)
        )
    );

    return {
        workload: Context.get(context, Workload),
        importPayments: Effect.andThen(Queue.offer(changes, ['transactions', 'transaction_entries']), TestClock.adjust('1 second')),
        changeSettings: Queue.offer(changes, ['settings']),
        flushEmbeddings: Effect.andThen(Queue.offer(changes, ['transactions', 'merchant_embedding_tags']), TestClock.adjust('2 seconds')),
        categorizeInBackground: Effect.andThen(Queue.offer(changes, ['transaction_entries']), TestClock.adjust('2 seconds'))
    };
});

describe('DatabaseMaintenanceService.refreshStatisticsAfter', () => {
    it.layer(Layer.merge(Layer.mock(SyncRecordRepository)({}), Reactivity.layer))('after imports', it => {
        it.effect('refreshes once after an import settles, not once per batch', () =>
            Effect.gen(function* () {
                const { statements, layer } = yield* makeRecordingDatabase;
                const { changeSettings, importPayments } = yield* startRefreshing(layer);

                yield* changeSettings;
                yield* TestClock.adjust('1 minute');
                expect(statements).toEqual([]);

                yield* Effect.repeat(importPayments, { times: 2 });
                expect(statements).toEqual([]);

                yield* TestClock.adjust('1 minute');
                expect(statements).toEqual(REFRESH_STATEMENTS);
            })
        );

        it.effect('is neither postponed nor repeated by embedding and categorization writes', () =>
            Effect.gen(function* () {
                const { statements, layer } = yield* makeRecordingDatabase;
                const { categorizeInBackground, flushEmbeddings, importPayments } = yield* startRefreshing(layer);

                yield* importPayments;
                yield* Effect.repeat(Effect.andThen(flushEmbeddings, categorizeInBackground), { times: 10 });
                expect(statements).toEqual(REFRESH_STATEMENTS);

                yield* TestClock.adjust('1 minute');
                yield* Effect.repeat(Effect.andThen(flushEmbeddings, TestClock.adjust('1 minute')), { times: 3 });
                expect(statements).toEqual(REFRESH_STATEMENTS);
            })
        );

        it.effect('keeps the old statistics while the database is busy and refreshes after the next import', () =>
            Effect.gen(function* () {
                const { directory, writer, readers } = yield* setupPayments;
                const { importPayments } = yield* startRefreshing(yield* provideConnections(writer, readers));
                const otherWriter = yield* Effect.acquireRelease(
                    Effect.sync(() => new DatabaseSync(join(directory, 'budgie.db'))),
                    connection => Effect.sync(() => void connection.close())
                );

                writer.exec('PRAGMA busy_timeout = 10');
                otherWriter.exec('BEGIN IMMEDIATE');
                yield* importPayments;
                yield* TestClock.adjust('1 minute');
                readers.forEach(reader => {
                    expect(readPlan(reader)).toContain('payments_category_idx');
                });

                otherWriter.exec('COMMIT');
                yield* importPayments;
                yield* TestClock.adjust('1 minute');
                readers.forEach(reader => {
                    expect(readPlan(reader)).toContain('payments_account_idx');
                });
            })
        );

        it.effect('lets user work through repeated imports while one reader is busy and then resets it once', () =>
            Effect.gen(function* () {
                const { statements, firstReader, layer } = yield* makeNamedConnections(false);
                const { importPayments, workload } = yield* startRefreshing(layer);
                const isReleased = yield* Deferred.make<void>();
                const importThenUserWork = Effect.gen(function* () {
                    yield* importPayments;
                    yield* TestClock.adjust('1 minute');
                    yield* Effect.forkChild(workload.runUser(Effect.sync(() => void statements.push('user work'))));
                    yield* TestClock.adjust('1 minute');
                });
                const refreshThenUserWork = ['writer: PRAGMA optimize', 'second reader: PRAGMA writable_schema = RESET', 'user work'];
                const whileBusy = ['first reader: BEGIN', ...refreshThenUserWork, ...refreshThenUserWork, ...refreshThenUserWork];

                yield* Effect.forkChild(firstReader.$client.withTransaction(Deferred.await(isReleased)));
                yield* Effect.repeat(importThenUserWork, { times: 2 });
                expect(statements).toEqual(whileBusy);

                yield* Deferred.succeed(isReleased, void 0);
                yield* TestClock.adjust('1 minute');
                expect(statements.slice(whileBusy.length)).toEqual([
                    'first reader: COMMIT',
                    'first reader: PRAGMA writable_schema = RESET'
                ]);
            })
        );

        it.effect('asks each reader once when the database closes during a refresh', () =>
            Effect.gen(function* () {
                const { statements, layer } = yield* makeNamedConnections(true);
                const { importPayments } = yield* startRefreshing(layer);

                yield* importPayments;
                yield* TestClock.adjust('1 hour');
                expect(statements).toEqual([
                    'writer: PRAGMA optimize',
                    'first reader: PRAGMA writable_schema = RESET',
                    'second reader: PRAGMA writable_schema = RESET'
                ]);
            })
        );

        it.effect('keeps the refresh of a single import that going to the background cancelled', () =>
            Effect.gen(function* () {
                const { statements, layer } = yield* makeRecordingDatabase;
                const { importPayments, workload } = yield* startRefreshing(layer);

                yield* Effect.forkChild(workload.run(Effect.sleep('1 minute')));
                yield* importPayments;
                yield* TestClock.adjust('10 seconds');
                yield* workload.interruptBackground;
                yield* TestClock.adjust('1 hour');
                expect(statements).toEqual([]);

                yield* workload.run(Effect.void);
                yield* TestClock.adjust('1 hour');
                expect(statements).toEqual(REFRESH_STATEMENTS);
            })
        );

        it.effect('refreshes once when an import lands just before work is allowed again', () =>
            Effect.gen(function* () {
                const { statements, layer } = yield* makeRecordingDatabase;
                const { importPayments, workload } = yield* startRefreshing(layer);

                yield* workload.interruptBackground;
                yield* importPayments;
                yield* TestClock.adjust('1 minute');
                yield* importPayments;
                yield* workload.run(Effect.void);
                yield* TestClock.adjust('1 hour');
                expect(statements).toEqual(REFRESH_STATEMENTS);
            })
        );

        it.effect('waits in the background and refreshes once work is allowed again', () =>
            Effect.gen(function* () {
                const { statements, layer } = yield* makeRecordingDatabase;
                const { importPayments, workload } = yield* startRefreshing(layer);
                const isReleased = yield* Deferred.make<void>();

                yield* Effect.forkChild(workload.run(Deferred.await(isReleased)));
                yield* importPayments;
                yield* TestClock.adjust('1 minute');
                yield* workload.interruptBackground;
                yield* Deferred.succeed(isReleased, void 0);
                yield* importPayments;
                yield* TestClock.adjust('1 minute');
                expect(statements).toEqual([]);

                yield* workload.run(Effect.void);
                yield* TestClock.adjust('1 minute');
                expect(statements).toEqual(REFRESH_STATEMENTS);
            })
        );
    });
});
