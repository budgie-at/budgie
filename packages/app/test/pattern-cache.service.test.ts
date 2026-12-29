import { describe, expect, it } from '@effect/vitest';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Layer from 'effect/Layer';
import * as Reactivity from 'effect/reactivity/Reactivity';
import * as Scope from 'effect/Scope';
import * as Stream from 'effect/Stream';
import * as TestClock from 'effect/testing/TestClock';

import { DatabaseChangeService } from '../src/@generic/drizzle/service/database-change.service';
import { PatternCacheService } from '../src/transaction/service/pattern-cache/pattern-cache.service';

import { inertDbLayer } from './fixture/inert-db-layer';

const testLayer = PatternCacheService.layer.pipe(
    Layer.provideMerge(DatabaseChangeService.layer),
    Layer.provideMerge(Layer.merge(Reactivity.layer, inertDbLayer))
);

const recordBackgroundWrite = (table: string) =>
    Effect.flatMap(DatabaseChangeService, service => service.record({ type: 'insert', tables: [table] })).pipe(
        Effect.provideService(DatabaseChangeService.IsBackgroundWrite, true)
    );

const makeRequest = Effect.map(PatternCacheService, patternCacheService => {
    let computeCount = 0;

    return Effect.suspend(() =>
        patternCacheService.memoize(
            'amount',
            Effect.sync(() => {
                computeCount += 1;

                return [];
            })
        )
    ).pipe(Effect.map(() => computeCount));
});

describe('PatternCacheService', () => {
    it.effect.each(['transactions', 'transaction_entries', 'transaction_tags'])(
        'recomputes a warm suggestion 50ms after a background write to %s while live refreshes are paced',
        table =>
            Effect.gen(function* () {
                const request = yield* makeRequest;

                expect(yield* request).toBe(1);
                yield* Effect.andThen(recordBackgroundWrite('syncs'), TestClock.adjust('100 millis'));
                expect(yield* request).toBe(1);

                yield* Effect.andThen(recordBackgroundWrite(table), TestClock.adjust('50 millis'));
                expect(yield* request).toBe(2);

                yield* Effect.andThen(recordBackgroundWrite('syncs'), TestClock.adjust('5 seconds'));
                expect(yield* request).toBe(2);
            }).pipe(Effect.provide(testLayer))
    );

    it.effect('recomputes after an explicit invalidation', () =>
        Effect.gen(function* () {
            const request = yield* makeRequest;

            yield* request;
            (yield* PatternCacheService).invalidate();
            expect(yield* request).toBe(2);
        }).pipe(Effect.provide(testLayer))
    );

    it.effect('stops listening for changes when its scope closes', () =>
        Effect.gen(function* () {
            const scope = yield* Scope.make();
            const listeners = { started: 0, stopped: 0 };
            const changes = Stream.callback<ReadonlyArray<string>>(() =>
                Effect.acquireRelease(
                    Effect.sync(() => void (listeners.started += 1)),
                    () => Effect.sync(() => void (listeners.stopped += 1))
                )
            );
            const databaseChangeService = Context.get(
                yield* Layer.buildWithScope(DatabaseChangeService.layer.pipe(Layer.provide(Reactivity.layer)), scope),
                DatabaseChangeService
            );

            yield* PatternCacheService.make.pipe(
                Effect.provideService(DatabaseChangeService, { ...databaseChangeService, changes }),
                Effect.provide(Reactivity.layer),
                Scope.provide(scope)
            );
            expect(listeners).toEqual({ started: 1, stopped: 0 });

            yield* Scope.close(scope, Exit.void);
            expect(listeners).toEqual({ started: 1, stopped: 1 });
        })
    );
});
