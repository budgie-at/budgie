import * as Context from 'effect/Context';
import * as Duration from 'effect/Duration';
import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';
import * as Queue from 'effect/Queue';
import * as Scope from 'effect/Scope';
import * as Stream from 'effect/Stream';
import * as SubscriptionRef from 'effect/SubscriptionRef';
import { addNetworkStateListener, getNetworkStateAsync, NetworkStateType } from 'expo-network';

import { NetworkTypeEnum } from '../enum/network-type.enum';
import { NativeCallError } from '../error/native-call.error';

import type { NetworkState } from 'expo-network';

export class NetworkService extends Context.Service<NetworkService>()('@budgie/app/NetworkService', {
    make: Effect.gen(function* () {
        const layerScope = yield* Effect.scope;

        const toNetworkType = (state: NetworkState): NetworkTypeEnum => {
            if (state.isConnected === false || state.type === NetworkStateType.NONE) {
                return NetworkTypeEnum.OFFLINE;
            }
            if (state.type === NetworkStateType.WIFI || state.type === NetworkStateType.ETHERNET) {
                return NetworkTypeEnum.WIFI;
            }

            return state.type === NetworkStateType.CELLULAR ? NetworkTypeEnum.CELLULAR : NetworkTypeEnum.UNKNOWN;
        };

        const networkType = yield* SubscriptionRef.make(NetworkTypeEnum.UNKNOWN);
        const publishNetworkState = (state: NetworkState) => SubscriptionRef.set(networkType, toNetworkType(state));
        const networkEvents = yield* Queue.unbounded<NetworkState>();

        const subscribe = Effect.acquireRelease(
            Effect.sync(() =>
                addNetworkStateListener(state => {
                    Queue.offerUnsafe(networkEvents, state);
                })
            ),
            subscription =>
                Effect.sync(() => {
                    subscription.remove();
                })
        ).pipe(Scope.provide(layerScope));

        const readInitialState = Effect.tryPromise({
            try: () => getNetworkStateAsync(),
            catch: cause => NativeCallError.make({ cause })
        }).pipe(Effect.timeout(Duration.seconds(1)), Effect.option);

        const startObserving = Effect.gen(function* () {
            yield* subscribe;
            const initialState = yield* readInitialState;
            const latestState = Option.orElse(Option.fromNullishOr((yield* Queue.clear(networkEvents)).at(-1)), () => initialState);

            if (Option.isSome(latestState)) {
                yield* publishNetworkState(latestState.value);
            }

            yield* Effect.forkIn(Stream.runForEach(Stream.fromQueue(networkEvents), publishNetworkState), layerScope);
        });

        const startup = yield* Effect.cached(Effect.forkIn(startObserving, layerScope));
        const ensureStarted = Effect.flatMap(startup, Fiber.join);

        return {
            current: Effect.andThen(ensureStarted, SubscriptionRef.get(networkType)),
            changes: Stream.unwrap(Effect.as(ensureStarted, SubscriptionRef.changes(networkType)))
        };
    })
}) {
    static readonly layer = Layer.effect(NetworkService, NetworkService.make);
}
