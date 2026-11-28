import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { AppleAvailabilityStatusEnum } from '../../../modules/apple-foundation-models/src/apple-availability-status.enum';
import { recommendFinanceChatModel } from '../utils/recommend-finance-chat-model.util';

import { AppleFoundationModelsAvailabilityService } from './apple-foundation-models-availability.service';

import type { LanguageEnum } from '@budgie/contracts';

export class FinanceChatModelRecommendationService extends Context.Service<FinanceChatModelRecommendationService>()(
    '@budgie/app/FinanceChatModelRecommendationService',
    {
        make: Effect.gen(function* () {
            const availabilityService = yield* AppleFoundationModelsAvailabilityService;

            return {
                recommend: Effect.fn('FinanceChatModelRecommendationService.recommend')(function* (language: LanguageEnum) {
                    const availability = yield* availabilityService.read;
                    const isLanguageSupported = yield* availabilityService.supportsLanguage(language);

                    return recommendFinanceChatModel({
                        isAvailable: availability.status === AppleAvailabilityStatusEnum.AVAILABLE,
                        isLanguageSupported
                    });
                })
            };
        })
    }
) {
    static readonly layer = Layer.effect(FinanceChatModelRecommendationService, FinanceChatModelRecommendationService.make).pipe(
        Layer.provide(AppleFoundationModelsAvailabilityService.layer)
    );
}
