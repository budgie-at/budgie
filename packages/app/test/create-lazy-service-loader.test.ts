import { Db } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as FetchHttpClient from 'effect/http/FetchHttpClient';
import * as Layer from 'effect/Layer';
import * as ManagedRuntime from 'effect/ManagedRuntime';
import * as SubscriptionRef from 'effect/SubscriptionRef';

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

    it.effect('reuses runtime singletons through Layer.CurrentMemoMap', () =>
        Effect.gen(function* () {
            const memoMap = Layer.makeMemoMapUnsafe();

            const lazyProbeLayer = Layer.effect(
                LazyProbeService,
                Effect.gen(function* () {
                    const workload = yield* Workload;
                    const db = yield* Db;

                    return {
                        run: value =>
                            Effect.map(
                                SubscriptionRef.updateAndGet(workload.foregroundCount, count => count + 1),
                                count => `${typeof db}:${value}:${count}`
                            )
                    };
                })
            ).pipe(Layer.provide(Workload.layer));

            const runtimeLayer = Layer.mergeAll(Workload.layer, Layer.succeed(Layer.CurrentMemoMap, memoMap)).pipe(
                Layer.provideMerge(Layer.mergeAll(inertDbLayer, FetchHttpClient.layer))
            );
            const runtime = ManagedRuntime.make(runtimeLayer, { memoMap });

            const withLazyProbe = createLazyServiceLoader(
                () => Promise.resolve({ service: LazyProbeService, layer: lazyProbeLayer }),
                loaded => loaded
            );

            const first = yield* Effect.promise(() =>
                runtime.runPromise(
                    Effect.gen(function* () {
                        const workload = yield* Workload;
                        yield* SubscriptionRef.update(workload.foregroundCount, count => count + 1);

                        return yield* withLazyProbe(service => service.run('first'));
                    })
                )
            );
            const second = yield* Effect.promise(() => runtime.runPromise(withLazyProbe(service => service.run('second'))));
            const finalCount = yield* Effect.promise(() =>
                runtime.runPromise(Effect.flatMap(Workload, workload => SubscriptionRef.get(workload.foregroundCount)))
            );

            yield* Effect.promise(() => runtime.dispose());

            expect(first).toBe('object:first:2');
            expect(second).toBe('object:second:3');
            expect(finalCount).toBe(3);
        })
    );
});
