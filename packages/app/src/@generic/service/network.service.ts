import * as Context from 'effect/Context';
import * as Duration from 'effect/Duration';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Queue from 'effect/Queue';
import * as Ref from 'effect/Ref';
import * as Semaphore from 'effect/Semaphore';
import * as Stream from 'effect/Stream';
import * as SubscriptionRef from 'effect/SubscriptionRef';
import { addNetworkStateListener, getNetworkStateAsync, NetworkStateType } from 'expo-network';

import { NetworkTypeEnum } from '../enum/network-type.enum';
import { NativeCallError } from '../error/native-call.error';

import type { NetworkState } from 'expo-network';

export class NetworkService extends Context.Service<NetworkService>()('@budgie/app/NetworkService', {
    make: Effect.gen(function* () {
        const layerScope = yield* Effect.scope;
        const startLock = yield* Semaphore.make(1);
        const started = yield* Ref.make(false);

        const toNetworkType = (state: NetworkState): NetworkTypeEnum => {
            if (state.isConnected === false || state.type === NetworkStateType.NONE) {
                return NetworkTypeEnum.OFFLINE;
            }
            if (state.type === NetworkStateType.WIFI || state.type === NetworkStateType.ETHERNET) {
                return NetworkTypeEnum.WIFI;
            }

            return state.type === NetworkStateType.CELLULAR ? NetworkTypeEnum.CELLULAR : NetworkTypeEnum.UNKNOWN;
        };

        const networkStates = Stream.callback<NetworkState>(queue =>
            Effect.acquireRelease(
                Effect.sync(() =>
                    addNetworkStateListener(state => {
                        Queue.offerUnsafe(queue, state);
                    })
                ),
                subscription =>
                    Effect.sync(() => {
                        subscription.remove();
                    })
            )
        );

        const networkType = yield* SubscriptionRef.make(NetworkTypeEnum.UNKNOWN);
        const publishNetworkState = (state: NetworkState) => SubscriptionRef.set(networkType, toNetworkType(state));

        const fetchInitialState = Effect.tryPromise({
            try: () => getNetworkStateAsync(),
            catch: cause => NativeCallError.make({ cause })
        }).pipe(Effect.flatMap(publishNetworkState), Effect.timeout(Duration.seconds(1)), Effect.ignore);

        const ensureStarted = startLock.withPermit(
            Effect.flatMap(Ref.get(started), isStarted =>
                isStarted
                    ? Effect.void
                    : fetchInitialState.pipe(
                          Effect.andThen(Effect.forkIn(Stream.runForEach(networkStates, publishNetworkState), layerScope)),
                          Effect.andThen(Ref.set(started, true))
                      )
            )
        );

        return {
            current: Effect.andThen(ensureStarted, SubscriptionRef.get(networkType)),
            changes: Stream.unwrap(Effect.as(ensureStarted, SubscriptionRef.changes(networkType)))
        };
    })
}) {
    static readonly layer = Layer.effect(NetworkService, NetworkService.make);
}
