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
            Effect.try({
                try: () =>
                    addNetworkStateListener(state => {
                        Queue.offerUnsafe(networkEvents, state);
                    }),
                catch: cause => NativeCallError.make({ cause })
            }),
            subscription =>
                Effect.sync(() => {
                    subscription.remove();
                })
        ).pipe(Scope.provide(layerScope), Effect.option);

        const readState = Effect.tryPromise({
            try: () => getNetworkStateAsync(),
            catch: cause => NativeCallError.make({ cause })
        }).pipe(Effect.timeout(Duration.seconds(1)), Effect.option);

        const takeLatestEvent = Effect.map(Queue.clear(networkEvents), events => Option.fromNullishOr(events.at(-1)));

        const readInitialState = Effect.gen(function* () {
            const read = yield* readState;
            const event = yield* takeLatestEvent;
            const isContradicted =
                Option.isSome(event) && Option.exists(read, state => toNetworkType(state) !== toNetworkType(event.value));

            if (!isContradicted) {
                return Option.orElse(event, () => read);
            }

            const freshRead = yield* readState;
            const laterEvent = yield* takeLatestEvent;

            return Option.orElse(laterEvent, () => Option.orElse(freshRead, () => event));
        });

        const startObserving = Effect.gen(function* () {
            const subscription = yield* subscribe;
            const settledState = yield* readInitialState;
            const initialState = Option.filter(
                settledState,
                state => Option.isSome(subscription) || toNetworkType(state) !== NetworkTypeEnum.OFFLINE
            );

            if (Option.isSome(initialState)) {
                yield* publishNetworkState(initialState.value);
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
