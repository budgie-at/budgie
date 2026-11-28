import { FinanceChatModelEnum, SettingsRepository } from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { AppleAvailabilityStatusEnum } from '../../../modules/apple-foundation-models/src/apple-availability-status.enum';

import { AppleFoundationModelsAvailabilityService } from './apple-foundation-models-availability.service';

export class FinanceChatModelRecommendationService extends Context.Service<FinanceChatModelRecommendationService>()(
    '@budgie/app/FinanceChatModelRecommendationService',
    {
        make: Effect.gen(function* () {
            const availabilityService = yield* AppleFoundationModelsAvailabilityService;
            const settingsRepository = yield* SettingsRepository;

            return {
                recommend: Effect.gen(function* () {
                    const settings = yield* settingsRepository.getSettings().pipe(Effect.orDie);
                    const availability = yield* availabilityService.read;
                    const isLanguageSupported = yield* availabilityService.supportsLanguage(settings.language);

                    return availability.status === AppleAvailabilityStatusEnum.AVAILABLE && isLanguageSupported
                        ? FinanceChatModelEnum.APPLE_FOUNDATION
                        : FinanceChatModelEnum.QWEN_1_7B;
                })
            };
        })
    }
) {
    static readonly layer = Layer.effect(FinanceChatModelRecommendationService, FinanceChatModelRecommendationService.make).pipe(
        Layer.provide([AppleFoundationModelsAvailabilityService.layer, SettingsRepository.layer])
    );
}
