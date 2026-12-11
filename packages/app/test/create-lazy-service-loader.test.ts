import { Db } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as FetchHttpClient from 'effect/http/FetchHttpClient';
import * as Layer from 'effect/Layer';
import * as ManagedRuntime from 'effect/ManagedRuntime';
import * as SubscriptionRef from 'effect/SubscriptionRef';

import { LazyServiceScope } from '../src/@generic/service/lazy-service-scope.service';
import { Workload } from '../src/@generic/service/workload.service';
import { createLazyServiceLoader } from '../src/@generic/utils/create-lazy-service-loader.util';

import { inertDbLayer } from './fixture/inert-db-layer';

class LazyProbeService extends Context.Service<
    LazyProbeService,
    {
        readonly run: (value: string) => Effect.Effect<string>;
    }
>()('@budgie/app/LazyProbeService') {}

describe('createLazyServiceLoader', () => {
    it.effect('defers module loading, caches concurrent calls, and passes ambient services', () =>
        Effect.gen(function* () {
            let loadCount = 0;
            let makeCount = 0;

            const lazyLayer = Layer.effect(
                LazyProbeService,
                Effect.gen(function* () {
                    const db = yield* Db;
                    makeCount += 1;

                    return {
                        run: value => Effect.succeed(`${typeof db}:${value}`)
                    };
                })
            );

            const withLazyProbe = createLazyServiceLoader(
                () => {
                    loadCount += 1;

                    return Promise.resolve({ service: LazyProbeService, layer: lazyLayer });
                },
                loaded => loaded
            );

            expect(loadCount).toBe(0);
            expect(makeCount).toBe(0);

            const results = yield* Effect.all(
                [
                    withLazyProbe(service => service.run('one')),
                    withLazyProbe(service => service.run('two')),
                    withLazyProbe(service => service.run('three'))
                ],
                { concurrency: 'unbounded' }
            );

            expect(results).toEqual(['object:one', 'object:two', 'object:three']);
            expect(loadCount).toBe(1);
            expect(makeCount).toBe(1);
        }).pipe(Effect.provide(inertDbLayer))
    );

    it.effect('reuses runtime singletons through Layer.CurrentMemoMap and releases on dispose', () =>
        Effect.gen(function* () {
            const memoMap = Layer.makeMemoMapUnsafe();
            let releaseCount = 0;

            const lazyProbeLayer = Layer.effect(
                LazyProbeService,
                Effect.gen(function* () {
                    const workload = yield* Workload;
                    const db = yield* Db;

                    yield* Effect.addFinalizer(() =>
                        Effect.sync(() => {
                            releaseCount += 1;
                        })
                    );

                    return {
                        run: value =>
                            Effect.map(
                                SubscriptionRef.updateAndGet(workload.foregroundCount, count => count + 1),
                                count => `${typeof db}:${value}:${count}`
                            )
                    };
                })
            ).pipe(Layer.provide(Workload.layer));

            const runtimeLayer = Layer.mergeAll(
                Workload.layer,
                Layer.succeed(Layer.CurrentMemoMap, memoMap),
                Layer.effect(LazyServiceScope, Effect.scope)
            ).pipe(Layer.provideMerge(Layer.mergeAll(inertDbLayer, FetchHttpClient.layer)));
            const runtime = ManagedRuntime.make(runtimeLayer, { memoMap });

            const withLazyProbe = createLazyServiceLoader(
                () => Promise.resolve({ service: LazyProbeService, layer: lazyProbeLayer }),
                loaded => loaded
            );

            const { first, second, finalCount } = yield* Effect.gen(function* () {
                const services = yield* runtime.contextEffect;

                return yield* Effect.gen(function* () {
                    const workload = yield* Workload;
                    yield* SubscriptionRef.update(workload.foregroundCount, count => count + 1);
                    const firstResult = yield* withLazyProbe(service => service.run('first'));
                    const secondResult = yield* withLazyProbe(service => service.run('second'));
                    const count = yield* SubscriptionRef.get(workload.foregroundCount);

                    return { first: firstResult, second: secondResult, finalCount: count };
                }).pipe(Effect.provide(services));
            }).pipe(Effect.ensuring(runtime.disposeEffect));

            expect(first).toBe('object:first:2');
            expect(second).toBe('object:second:3');
            expect(finalCount).toBe(3);
            expect(releaseCount).toBe(1);
        })
    );
});
