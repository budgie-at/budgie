import * as Effect from 'effect/Effect';
import * as Queue from 'effect/Queue';

import { NativeCallError } from '../../@generic/error/native-call.error';

import type { AppleEventType } from '../../../modules/apple-foundation-models/src/apple-event.type';
import type { AppleFoundationModelsClientInterface } from '../../../modules/apple-foundation-models/src/apple-foundation-models-client.interface';
import type { AppleStartRequestInterface } from '../../../modules/apple-foundation-models/src/apple-start-request.interface';

export const startAppleRequest = (
    client: AppleFoundationModelsClientInterface,
    startRequest: AppleStartRequestInterface,
    nativeEvents: Queue.Queue<AppleEventType>
) =>
    Effect.acquireRelease(
        Effect.sync(() =>
            client.addListener('onEvent', event => {
                if (event.requestId === startRequest.requestId) {
                    Queue.offerUnsafe(nativeEvents, event);
                }
            })
        ),
        subscription =>
            Effect.sync(() => {
                subscription.remove();
            })
    ).pipe(
        Effect.andThen(
            Effect.addFinalizer(() =>
                Effect.tryPromise({
                    try: () => client.cancel(startRequest.requestId),
                    catch: cause => NativeCallError.make({ cause })
                }).pipe(Effect.ignore)
            )
        ),
        Effect.andThen(Effect.uninterruptible(Effect.promise(() => client.start(startRequest))))
    );
