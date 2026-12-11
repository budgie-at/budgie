import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';
import * as Scope from 'effect/Scope';
import * as Semaphore from 'effect/Semaphore';

import { isDefined } from '@rnw-community/shared';

import { LazyServiceScope } from '../service/lazy-service-scope.service';

export const createLazyServiceLoader = <TModule, Identifier, Shape, RIn, E = never>(
    loadModule: () => Promise<TModule>,
    select: (loaded: TModule) => {
        readonly service: Context.Key<Identifier, Shape>;
        readonly layer: Layer.Layer<Identifier, E, RIn>;
    }
) => {
    const fallbackScope = Scope.makeUnsafe();
    const lock = Semaphore.makeUnsafe(1);
    const cachedByScope = new WeakMap<Scope.Scope, Shape>();

    const resolve = lock.withPermit(
        Effect.gen(function* () {
            const targetScope = yield* Effect.serviceOption(LazyServiceScope).pipe(Effect.map(Option.getOrElse(() => fallbackScope)));
            const cached = cachedByScope.get(targetScope);

            if (isDefined(cached)) {
                return cached;
            }

            const memoMapOption = yield* Effect.serviceOption(Layer.CurrentMemoMap);
            const { service, layer } = yield* Effect.promise(loadModule).pipe(Effect.map(select));
            const serviceContext = Option.isSome(memoMapOption)
                ? yield* Layer.buildWithMemoMap(layer, memoMapOption.value, targetScope)
                : yield* Layer.buildWithScope(layer, targetScope);
            const resolved = Context.get(serviceContext, service);

            cachedByScope.set(targetScope, resolved);
            yield* Scope.addFinalizer(
                targetScope,
                Effect.sync(() => {
                    cachedByScope.delete(targetScope);
                })
            );

            return resolved;
        })
    );

    return <A, UseError, UseRequirements>(use: (service: Shape) => Effect.Effect<A, UseError, UseRequirements>) =>
        Effect.flatMap(resolve, use);
};
