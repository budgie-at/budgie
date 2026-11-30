import * as Context from 'effect/Context';
import * as Duration from 'effect/Duration';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Semaphore from 'effect/Semaphore';
import * as Stream from 'effect/Stream';

import { isDefined } from '@rnw-community/shared';

import { AppleFoundationModelsModule } from '../../../modules/apple-foundation-models';
import { AppleAvailabilityStatusEnum } from '../../../modules/apple-foundation-models/src/apple-availability-status.enum';
import { AppleUnavailableReasonEnum } from '../../../modules/apple-foundation-models/src/apple-unavailable-reason.enum';
import { appStateChanges } from '../../@generic/constant/app-state-changes.constant';
import { isAiEnabled } from '../../@generic/utils/is-ai-enabled.util';

import type { AppleAvailabilityType } from '../../../modules/apple-foundation-models/src/apple-availability.type';
import type { LanguageEnum } from '@budgie/contracts';

export class AppleFoundationModelsAvailabilityService extends Context.Service<AppleFoundationModelsAvailabilityService>()(
    '@budgie/app/AppleFoundationModelsAvailabilityService',
    {
        make: Effect.gen(function* () {
            const requestPermit = yield* Semaphore.make(1);
            const nativeModule = AppleFoundationModelsModule;
            const pollInterval = Duration.seconds(5);
            const platformUnavailable: AppleAvailabilityType = {
                status: AppleAvailabilityStatusEnum.UNAVAILABLE,
                reason: AppleUnavailableReasonEnum.PLATFORM
            };
            const unknownUnavailable: AppleAvailabilityType = {
                status: AppleAvailabilityStatusEnum.UNAVAILABLE,
                reason: AppleUnavailableReasonEnum.UNKNOWN
            };

            const toKey = (availability: AppleAvailabilityType): string =>
                availability.status === AppleAvailabilityStatusEnum.AVAILABLE
                    ? `${availability.status}:${availability.contextSize}`
                    : `${availability.status}:${availability.reason}`;

            const read: Effect.Effect<AppleAvailabilityType> = Effect.suspend(() =>
                isAiEnabled() && isDefined(nativeModule)
                    ? Effect.try({ try: () => nativeModule.availability(), catch: () => unknownUnavailable }).pipe(
                          Effect.match({ onSuccess: availability => availability, onFailure: () => unknownUnavailable })
                      )
                    : Effect.succeed(platformUnavailable)
            );

            const supportsLanguage = (language: LanguageEnum): Effect.Effect<boolean> =>
                Effect.suspend(() =>
                    isAiEnabled() && isDefined(nativeModule)
                        ? Effect.try({ try: () => nativeModule.supportsLocale(language), catch: () => false }).pipe(
                              Effect.match({ onSuccess: isSupported => isSupported, onFailure: () => false })
                          )
                        : Effect.succeed(false)
                );

            const isReadyFor = (language: LanguageEnum): Effect.Effect<boolean> =>
                Effect.flatMap(read, availability =>
                    availability.status === AppleAvailabilityStatusEnum.AVAILABLE ? supportsLanguage(language) : Effect.succeed(false)
                );

            const isModelNotReady = (availability: AppleAvailabilityType): boolean =>
                availability.status === AppleAvailabilityStatusEnum.UNAVAILABLE &&
                availability.reason === AppleUnavailableReasonEnum.MODEL_NOT_READY;

            const track = (availability: AppleAvailabilityType): Stream.Stream<AppleAvailabilityType> =>
                isModelNotReady(availability)
                    ? Stream.concat(
                          Stream.make(availability),
                          Stream.fromEffect(Effect.delay(read, pollInterval)).pipe(Stream.flatMap(track))
                      )
                    : Stream.make(availability);

            const poll = Stream.fromEffect(read).pipe(Stream.flatMap(track));

            const changes: Stream.Stream<AppleAvailabilityType> = Stream.merge(
                poll,
                appStateChanges.pipe(
                    Stream.filter(state => state === 'active'),
                    Stream.flatMap(() => poll, { concurrency: 'unbounded' })
                )
            ).pipe(Stream.changesWith((previous, next) => toKey(previous) === toKey(next)));

            return { read, supportsLanguage, isReadyFor, changes, requestPermit };
        })
    }
) {
    static readonly layer = Layer.effect(AppleFoundationModelsAvailabilityService, AppleFoundationModelsAvailabilityService.make);
}
