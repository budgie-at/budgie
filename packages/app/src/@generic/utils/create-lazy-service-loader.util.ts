import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';
import * as Scope from 'effect/Scope';
import * as Semaphore from 'effect/Semaphore';

import { isDefined } from '@rnw-community/shared';

export const createLazyServiceLoader = <TModule, Identifier, Shape, RIn, E = never>(
    loadModule: () => Promise<TModule>,
    select: (loaded: TModule) => {
        readonly service: Context.Key<Identifier, Shape>;
        readonly layer: Layer.Layer<Identifier, E, RIn>;
    }
) => {
    const scope = Scope.makeUnsafe();
    const lock = Semaphore.makeUnsafe(1);
    const cachedByMemoMap = new WeakMap<Layer.MemoMap, Shape>();
    let cachedDefault: Shape | null = null;

    const resolve = lock.withPermit(
        Effect.gen(function* () {
            const memoMapOption = yield* Effect.serviceOption(Layer.CurrentMemoMap);
            const cached = Option.isSome(memoMapOption) ? cachedByMemoMap.get(memoMapOption.value) : cachedDefault;

            if (isDefined(cached)) {
                return cached;
            }

            const loaded = yield* Effect.promise(loadModule);
            const { service, layer } = select(loaded);
            const serviceContext = Option.isSome(memoMapOption)
                ? yield* Layer.buildWithMemoMap(layer, memoMapOption.value, scope)
                : yield* Layer.buildWithScope(layer, scope);
            const resolved = Context.get(serviceContext, service);

            if (Option.isSome(memoMapOption)) {
                cachedByMemoMap.set(memoMapOption.value, resolved);
            } else {
                cachedDefault = resolved;
            }

            return resolved;
        })
    );

    return <A, UseError, UseRequirements>(use: (service: Shape) => Effect.Effect<A, UseError, UseRequirements>) =>
        Effect.flatMap(resolve, use);
};
