import { describe, expect, it } from '@effect/vitest';
import * as Clock from 'effect/Clock';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Fiber from 'effect/Fiber';
import * as FetchHttpClient from 'effect/http/FetchHttpClient';
import * as Layer from 'effect/Layer';
import * as Reactivity from 'effect/reactivity/Reactivity';
import * as Scope from 'effect/Scope';
import * as Stream from 'effect/Stream';
import * as SubscriptionRef from 'effect/SubscriptionRef';
import * as TestClock from 'effect/testing/TestClock';

import { DatabaseChangeService } from '../src/@generic/drizzle/service/database-change.service';
import { Workload } from '../src/@generic/service/workload.service';

import { inertDbLayer } from './fixture/inert-db-layer';

const testLayer = DatabaseChangeService.layer.pipe(Layer.provideMerge(Reactivity.layer));

const workloadTestLayer = Workload.layer.pipe(Layer.provideMerge(Layer.mergeAll(testLayer, inertDbLayer, FetchHttpClient.layer)));

const recordTables = (...tables: string[]) => Effect.flatMap(DatabaseChangeService, service => service.record({ type: 'insert', tables }));

const recordBackgroundTables = (...tables: string[]) =>
    Effect.provideService(recordTables(...tables), DatabaseChangeService.IsBackgroundWrite, true);

const recordBackgroundWrite = recordBackgroundTables('transactions');

const recordUserWrite = Effect.flatMap(DatabaseChangeService, service => service.record({ type: 'update', tables: ['accounts'] }));

const trackRefreshes = Effect.gen(function* () {
    const reactivity = yield* Reactivity.Reactivity;
    const startedAt = yield* Clock.currentTimeMillis;
    const refreshes: Array<{ readonly table: string; readonly at: number }> = [];
    const context = yield* Effect.context();

    ['transactions', 'accounts', 'transaction_entries', 'syncs'].forEach(table =>
        reactivity.registerUnsafe([table], () => {
            refreshes.push({ table, at: Effect.runSyncWith(context)(Clock.currentTimeMillis) - startedAt });
        })
    );

    return refreshes;
});

describe('DatabaseChangeService', () => {
    it.effect('coalesces consecutive transaction boundaries within 50ms into a single flush', () =>
        Effect.gen(function* () {
            const databaseChangeService = yield* DatabaseChangeService;
            const emitted: Array<ReadonlyArray<string>> = [];
            const collector = yield* Stream.runForEach(databaseChangeService.changes, tables =>
                Effect.sync(() => {
                    emitted.push(tables);
                })
            ).pipe(Effect.forkChild);

            yield* Effect.yieldNow;

            yield* databaseChangeService.transactionBoundary(databaseChangeService.record({ type: 'insert', tables: ['transactions'] }));
            expect(emitted).toEqual([]);

            yield* TestClock.adjust('20 millis');
            expect(emitted).toEqual([]);

            yield* databaseChangeService.transactionBoundary(databaseChangeService.record({ type: 'update', tables: ['accounts'] }));
            expect(emitted).toEqual([]);

            yield* TestClock.adjust('30 millis');
            yield* Effect.yieldNow;

            expect(emitted).toEqual([['transactions', 'accounts']]);

            yield* Fiber.interrupt(collector);
        }).pipe(Effect.provide(testLayer))
    );

    it.effect('holds flush while an outer transaction remains open across 50ms and flushes 50ms after release', () =>
        Effect.gen(function* () {
            const databaseChangeService = yield* DatabaseChangeService;
            const collected = yield* Stream.take(databaseChangeService.changes, 1).pipe(Stream.runCollect, Effect.forkChild);

            yield* Effect.yieldNow;

            yield* databaseChangeService.transactionBoundary(
                Effect.gen(function* () {
                    yield* databaseChangeService.record({ type: 'insert', tables: ['transactions'] });
                    yield* TestClock.adjust('100 millis');
                    expect(collected.pollUnsafe()).toBeUndefined();
                })
            );

            yield* Effect.yieldNow;
            expect(collected.pollUnsafe()).toBeUndefined();

            yield* TestClock.adjust('49 millis');
            yield* Effect.yieldNow;
            expect(collected.pollUnsafe()).toBeUndefined();

            yield* TestClock.adjust('1 millis');
            const tables = yield* Fiber.join(collected);

            expect(tables).toEqual([['transactions']]);
        }).pipe(Effect.provide(testLayer))
    );

    it.effect('lazily builds delete dependents and invalidates cascading child tables on delete', () =>
        Effect.gen(function* () {
            const service = yield* DatabaseChangeService;
            const streamFiber = yield* service.changes.pipe(Stream.take(1), Stream.runCollect, Effect.forkChild);

            yield* Effect.yieldNow;
            yield* service.record({ type: 'delete', tables: ['accounts'] });
            yield* TestClock.adjust('50 millis');

            const [tables] = yield* Fiber.join(streamFiber);

            expect(tables).toContain('accounts');
            expect(tables).toContain('transactions');
            expect(tables).toContain('transaction_entries');
        }).pipe(Effect.provide(testLayer))
    );

    it.effect('refreshes 50ms after an isolated write from any origin', () =>
        Effect.gen(function* () {
            const refreshes = yield* trackRefreshes;

            yield* recordBackgroundWrite;
            yield* TestClock.adjust('49 millis');
            expect(refreshes).toEqual([]);

            yield* TestClock.adjust('1 millis');
            expect(refreshes).toEqual([{ table: 'transactions', at: 50 }]);

            yield* TestClock.adjust('5 seconds');
            yield* recordUserWrite;
            yield* TestClock.adjust('50 millis');
            expect(refreshes.at(-1)).toEqual({ table: 'accounts', at: 5100 });
            expect(refreshes).toHaveLength(2);
        }).pipe(Effect.provide(testLayer))
    );

    it.effect('refreshes at most once per second during sustained background writes and once more after the last one', () =>
        Effect.gen(function* () {
            const refreshes = yield* trackRefreshes;

            yield* Effect.andThen(recordBackgroundWrite, TestClock.adjust('100 millis')).pipe(Effect.repeat({ times: 24 }));
            expect(refreshes.map(({ at }) => at)).toEqual([50, 1050, 2050]);

            yield* TestClock.adjust('10 seconds');
            expect(refreshes.map(({ at }) => at)).toEqual([50, 1050, 2050, 3050]);
        }).pipe(Effect.provide(testLayer))
    );

    it.effect('keeps publishing changes 50ms after each write while refreshes are paced', () =>
        Effect.gen(function* () {
            const databaseChangeService = yield* DatabaseChangeService;
            let publishedCount = 0;

            yield* Stream.runForEach(databaseChangeService.changes, () =>
                Effect.sync(() => {
                    publishedCount += 1;
                })
            ).pipe(Effect.forkScoped);
            yield* Effect.yieldNow;
            yield* Effect.andThen(recordBackgroundWrite, TestClock.adjust('100 millis')).pipe(Effect.repeat({ times: 9 }));

            expect(publishedCount).toBe(10);
        }).pipe(Effect.provide(testLayer))
    );

    it.effect('refreshes a user write within 50ms during a background burst, together with the waiting background tables', () =>
        Effect.gen(function* () {
            const refreshes = yield* trackRefreshes;

            yield* Effect.andThen(recordBackgroundWrite, TestClock.adjust('100 millis')).pipe(Effect.repeat({ times: 3 }));
            yield* recordUserWrite;
            yield* TestClock.adjust('50 millis');

            expect(refreshes).toEqual([
                { table: 'transactions', at: 50 },
                { table: 'transactions', at: 450 },
                { table: 'accounts', at: 450 }
            ]);
        }).pipe(Effect.provide(testLayer))
    );

    it.effect('restarts the gap after each background refresh and lets a user write end it', () =>
        Effect.gen(function* () {
            const refreshes = yield* trackRefreshes;

            yield* Effect.andThen(recordBackgroundWrite, TestClock.adjust('500 millis'));
            yield* Effect.andThen(recordUserWrite, TestClock.adjust('100 millis'));
            yield* Effect.andThen(recordBackgroundWrite, TestClock.adjust('100 millis')).pipe(Effect.repeat({ times: 1 }));
            yield* TestClock.adjust('5 seconds');

            expect(refreshes).toEqual([
                { table: 'transactions', at: 50 },
                { table: 'accounts', at: 550 },
                { table: 'transactions', at: 650 },
                { table: 'transactions', at: 1650 }
            ]);
        }).pipe(Effect.provide(testLayer))
    );

    it.effect.each([
        { writeAt: 1020, heldFor: 0, refreshedAt: 1070 },
        { writeAt: 900, heldFor: 300, refreshedAt: 1250 }
    ])('refreshes every table of a commit made at $writeAt ms together with the waiting ones', ({ writeAt, heldFor, refreshedAt }) =>
        Effect.gen(function* () {
            const { transactionBoundary } = yield* DatabaseChangeService;
            const refreshes = yield* trackRefreshes;

            yield* Effect.andThen(recordBackgroundTables('syncs'), TestClock.adjust('100 millis'));
            yield* Effect.andThen(recordBackgroundTables('syncs'), TestClock.adjust(writeAt - 100));
            yield* transactionBoundary(Effect.andThen(recordBackgroundTables('transactions', 'accounts'), TestClock.adjust(heldFor)));
            yield* TestClock.adjust('5 seconds');

            expect(refreshes).toEqual([
                { table: 'syncs', at: 50 },
                { table: 'syncs', at: refreshedAt },
                { table: 'transactions', at: refreshedAt },
                { table: 'accounts', at: refreshedAt }
            ]);
        }).pipe(Effect.provide(testLayer))
    );

    it.effect('keeps refreshing between back-to-back transactions that never leave 50ms free', () =>
        Effect.gen(function* () {
            const { transactionBoundary } = yield* DatabaseChangeService;
            const refreshes = yield* trackRefreshes;

            yield* Effect.andThen(recordBackgroundTables('syncs'), TestClock.adjust('100 millis')).pipe(Effect.repeat({ times: 1 }));
            yield* transactionBoundary(Effect.andThen(recordBackgroundWrite, TestClock.adjust('90 millis'))).pipe(
                Effect.andThen(TestClock.adjust('10 millis')),
                Effect.repeat({ times: 29 })
            );

            expect(refreshes).toEqual([
                { table: 'syncs', at: 50 },
                { table: 'syncs', at: 1090 },
                { table: 'transactions', at: 1090 },
                { table: 'transactions', at: 2090 },
                { table: 'transactions', at: 3090 }
            ]);
        }).pipe(Effect.provide(testLayer))
    );

    it.effect.each([
        { reason: 'they end', settle: TestClock.adjust('5 seconds') },
        { reason: 'the database closes', settle: Effect.flatMap(DatabaseChangeService, service => service.discardPending) }
    ])('groups writes for 50ms again when back-to-back transactions stop because $reason', ({ settle }) =>
        Effect.gen(function* () {
            const { transactionBoundary } = yield* DatabaseChangeService;
            const refreshes = yield* trackRefreshes;

            yield* transactionBoundary(Effect.andThen(recordBackgroundWrite, TestClock.adjust('90 millis'))).pipe(
                Effect.andThen(TestClock.adjust('10 millis')),
                Effect.repeat({ times: 5 })
            );
            yield* settle;
            const settledCount = refreshes.length;

            yield* Effect.andThen(recordBackgroundWrite, TestClock.adjust('49 millis'));
            expect(refreshes).toHaveLength(settledCount);

            yield* TestClock.adjust('1 millis');
            expect(refreshes).toHaveLength(settledCount + 1);
        }).pipe(Effect.provide(testLayer))
    );

    it.effect.each([
        { origin: 'background', isBackgroundWrite: true, refreshedAt: [50, 1050] },
        { origin: 'user', isBackgroundWrite: false, refreshedAt: [50, 100] }
    ])('refreshes again for a $origin write recorded while a refresh is running', ({ isBackgroundWrite, refreshedAt }) =>
        Effect.gen(function* () {
            const reactivity = yield* Reactivity.Reactivity;
            const refreshes = yield* trackRefreshes;
            const context = yield* Effect.context<DatabaseChangeService>();

            const unregister = reactivity.registerUnsafe(['transactions'], () => {
                unregister();
                Effect.runSyncWith(context)(
                    Effect.provideService(recordTables('transactions'), DatabaseChangeService.IsBackgroundWrite, isBackgroundWrite)
                );
            });

            yield* recordBackgroundWrite;
            yield* TestClock.adjust('5 seconds');

            expect(refreshes.map(({ at }) => at)).toEqual(refreshedAt);
        }).pipe(Effect.provide(testLayer))
    );

    it.effect('refreshes only after an open transaction ends, also when it is rolled back or interrupted', () =>
        Effect.gen(function* () {
            const { transactionBoundary } = yield* DatabaseChangeService;
            const refreshes = yield* trackRefreshes;

            yield* transactionBoundary(
                Effect.gen(function* () {
                    yield* recordBackgroundWrite;
                    yield* TestClock.adjust('300 millis');
                    expect(refreshes).toEqual([]);

                    return yield* Effect.fail('rolled back');
                })
            ).pipe(Effect.exit);
            yield* TestClock.adjust('50 millis');
            expect(refreshes).toEqual([{ table: 'transactions', at: 350 }]);

            const interrupted = yield* transactionBoundary(Effect.andThen(recordUserWrite, Effect.never)).pipe(Effect.forkChild);
            yield* TestClock.adjust('100 millis');
            yield* Fiber.interrupt(interrupted);
            expect(refreshes).toHaveLength(1);

            yield* TestClock.adjust('50 millis');
            expect(refreshes).toEqual([
                { table: 'transactions', at: 350 },
                { table: 'accounts', at: 500 }
            ]);
        }).pipe(Effect.provide(testLayer))
    );

    it.effect('treats queued background jobs as background writes and user jobs as user writes', () =>
        Effect.gen(function* () {
            const workload = yield* Workload;
            const readOrigin = Effect.map(DatabaseChangeService.IsBackgroundWrite, Boolean);

            expect(yield* workload.run(readOrigin)).toBe(true);
            expect(yield* workload.runScheduled(readOrigin)).toBe(true);
            expect(yield* workload.runUser(readOrigin)).toBe(false);
            expect(yield* readOrigin).toBe(false);
        }).pipe(Effect.provide(workloadTestLayer))
    );

    it.effect.each([
        { scenario: 'background work ends', counts: [{ count: 0, heldFor: 5000 }], refreshedAt: [50, 400] },
        {
            scenario: 'work that restarted within 100ms ends for good',
            counts: [
                { count: 0, heldFor: 50 },
                { count: 1, heldFor: 150 },
                { count: 0, heldFor: 5000 }
            ],
            refreshedAt: [50, 600]
        }
    ])('refreshes 100ms after $scenario instead of waiting out the gap', ({ counts, refreshedAt }) =>
        Effect.gen(function* () {
            const databaseChangeService = yield* DatabaseChangeService;
            const activeWorkCount = yield* SubscriptionRef.make(1);
            const refreshes = yield* trackRefreshes;

            yield* databaseChangeService.refreshWhenIdle(SubscriptionRef.changes(activeWorkCount));
            yield* Effect.andThen(recordBackgroundWrite, TestClock.adjust('100 millis')).pipe(Effect.repeat({ times: 2 }));
            expect(refreshes.map(({ at }) => at)).toEqual([50]);

            yield* Effect.forEach(counts, ({ count, heldFor }) =>
                Effect.andThen(SubscriptionRef.set(activeWorkCount, count), TestClock.adjust(heldFor))
            );
            expect(refreshes.map(({ at }) => at)).toEqual(refreshedAt);
        }).pipe(Effect.provide(testLayer))
    );

    it.effect('watches for idle once across restarts of the app shell and stops with the service', () =>
        Effect.gen(function* () {
            const scope = yield* Scope.make();
            const { refreshWhenIdle } = Context.get(yield* Layer.buildWithScope(testLayer, scope), DatabaseChangeService);
            const watchers = { started: 0, stopped: 0 };
            const activeWorkCount = Stream.callback<number>(() =>
                Effect.acquireRelease(
                    Effect.sync(() => void (watchers.started += 1)),
                    () => Effect.sync(() => void (watchers.stopped += 1))
                )
            );

            yield* refreshWhenIdle(activeWorkCount).pipe(Effect.repeat({ times: 2 }));
            yield* TestClock.adjust('1 second');
            expect(watchers).toEqual({ started: 1, stopped: 0 });

            yield* Scope.close(scope, Exit.void);
            expect(watchers).toEqual({ started: 1, stopped: 1 });
        })
    );

    it.effect('holds a waiting refresh while another transaction is open', () =>
        Effect.gen(function* () {
            const { transactionBoundary } = yield* DatabaseChangeService;
            const refreshes = yield* trackRefreshes;

            yield* Effect.andThen(recordBackgroundWrite, TestClock.adjust('100 millis')).pipe(Effect.repeat({ times: 1 }));
            yield* transactionBoundary(TestClock.adjust('2 seconds'));

            expect(refreshes.map(({ at }) => at)).toEqual([50, 2200]);
        }).pipe(Effect.provide(testLayer))
    );

    it.effect('refreshes waiting tables once after the app returns from a long suspension', () =>
        Effect.gen(function* () {
            const refreshes = yield* trackRefreshes;

            yield* Effect.andThen(recordBackgroundWrite, TestClock.adjust('100 millis')).pipe(Effect.repeat({ times: 1 }));
            yield* TestClock.adjust('1 hour');
            expect(refreshes).toHaveLength(2);

            yield* recordBackgroundWrite;
            yield* TestClock.adjust('50 millis');
            expect(refreshes).toHaveLength(3);
        }).pipe(Effect.provide(testLayer))
    );

    it.effect('keeps waiting refreshes through a failed database swap and drops them when the database closes', () =>
        Effect.gen(function* () {
            const swapScope = yield* Scope.make();
            const context = yield* Layer.buildWithScope(workloadTestLayer, swapScope);

            yield* Effect.gen(function* () {
                const workload = yield* Workload;
                const databaseChangeService = yield* DatabaseChangeService;
                const recordWrite = Effect.provideService(recordBackgroundWrite, DatabaseChangeService, databaseChangeService);
                const refreshes = yield* trackRefreshes;
                const job = yield* workload
                    .run(Effect.andThen(recordWrite, databaseChangeService.transactionBoundary(Effect.andThen(recordWrite, Effect.never))))
                    .pipe(Effect.forkChild);

                yield* TestClock.adjust('100 millis');
                expect(refreshes).toEqual([]);

                yield* workload.block;
                yield* Fiber.interrupt(job);
                yield* workload.runForeground(Effect.fail('swap failed')).pipe(Effect.exit);
                yield* workload.unblock;
                yield* TestClock.adjust('50 millis');
                expect(refreshes).toEqual([{ table: 'transactions', at: 150 }]);

                yield* recordWrite;
                yield* TestClock.adjust('60 millis');
                yield* Scope.close(swapScope, Exit.void);
                yield* TestClock.adjust('5 seconds');
                expect(refreshes).toHaveLength(1);
            }).pipe(Effect.provideContext(context));
        })
    );

    it.effect('discards waiting refreshes and unpublished changes, then refreshes the next write as usual', () =>
        Effect.gen(function* () {
            const databaseChangeService = yield* DatabaseChangeService;
            const refreshes = yield* trackRefreshes;
            const published: Array<ReadonlyArray<string>> = [];

            yield* Stream.runForEach(databaseChangeService.changes, tables => Effect.sync(() => void published.push(tables))).pipe(
                Effect.forkScoped
            );
            yield* Effect.yieldNow;
            yield* Effect.andThen(recordBackgroundWrite, TestClock.adjust('100 millis')).pipe(Effect.repeat({ times: 1 }));
            yield* recordUserWrite;
            yield* databaseChangeService.discardPending;
            yield* databaseChangeService.discardPending;
            yield* TestClock.adjust('5 seconds');
            expect(refreshes).toEqual([{ table: 'transactions', at: 50 }]);
            expect(published).toEqual([['transactions'], ['transactions']]);

            yield* recordBackgroundWrite;
            yield* databaseChangeService.discardPending;
            yield* recordBackgroundWrite;
            yield* Effect.andThen(TestClock.adjust('100 millis'), recordBackgroundWrite);
            yield* TestClock.adjust('5 seconds');
            expect(refreshes.map(({ at }) => at)).toEqual([50, 5250, 6250]);
        }).pipe(Effect.provide(testLayer))
    );

    it.effect('discards changes of a transaction that is still open and keeps holding refreshes until it ends', () =>
        Effect.gen(function* () {
            const databaseChangeService = yield* DatabaseChangeService;
            const refreshes = yield* trackRefreshes;

            yield* databaseChangeService.transactionBoundary(
                Effect.gen(function* () {
                    yield* recordUserWrite;
                    yield* databaseChangeService.discardPending;
                    yield* recordBackgroundWrite;
                    yield* TestClock.adjust('2 seconds');
                    expect(refreshes).toEqual([]);
                })
            );
            yield* TestClock.adjust('50 millis');

            expect(refreshes).toEqual([{ table: 'transactions', at: 2050 }]);
        }).pipe(Effect.provide(testLayer))
    );
});
