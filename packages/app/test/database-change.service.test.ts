import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';
import * as Layer from 'effect/Layer';
import * as Reactivity from 'effect/reactivity/Reactivity';
import * as Stream from 'effect/Stream';
import * as TestClock from 'effect/testing/TestClock';

import { DatabaseChangeService } from '../src/@generic/drizzle/service/database-change.service';

const testLayer = DatabaseChangeService.layer.pipe(Layer.provideMerge(Reactivity.layer));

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
});
