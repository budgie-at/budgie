import { FinanceChatModelEnum, LanguageEnum, SettingsRepository } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Stream from 'effect/Stream';
import { vi } from 'vitest';

import { AppleAvailabilityStatusEnum } from '../modules/apple-foundation-models/src/apple-availability-status.enum';
import { AppleUnavailableReasonEnum } from '../modules/apple-foundation-models/src/apple-unavailable-reason.enum';
import { AppleFoundationModelsAvailabilityService } from '../src/finance-chat/service/apple-foundation-models-availability.service';
import { FinanceChatModelRecommendationService } from '../src/finance-chat/service/finance-chat-model-recommendation.service';
import { DEFAULT_SETTINGS } from '../src/settings/constants/default-settings.constant';

import { inertDbLayer } from './fixture/inert-db-layer';

import type { AppleAvailabilityType } from '../modules/apple-foundation-models/src/apple-availability.type';

vi.mock('../src/finance-chat/service/apple-foundation-models-availability.service', async () => ({
    AppleFoundationModelsAvailabilityService: (await import('./fixture/mock-modules')).tagModule('AppleAvailability')
}));

const AVAILABLE: AppleAvailabilityType = { status: AppleAvailabilityStatusEnum.AVAILABLE, contextSize: 4096 };
const NOT_ENABLED: AppleAvailabilityType = {
    status: AppleAvailabilityStatusEnum.UNAVAILABLE,
    reason: AppleUnavailableReasonEnum.APPLE_INTELLIGENCE_DISABLED
};

const layerFor = (availability: AppleAvailabilityType, language: LanguageEnum, supportedLanguages: readonly LanguageEnum[]) =>
    Layer.effect(FinanceChatModelRecommendationService, FinanceChatModelRecommendationService.make).pipe(
        Layer.provide([
            Layer.mock(AppleFoundationModelsAvailabilityService)({
                read: Effect.succeed(availability),
                supportsLanguage: requested => Effect.succeed(supportedLanguages.includes(requested)),
                changes: Stream.make(availability)
            }),
            Layer.mock(SettingsRepository)({ getSettings: () => Effect.succeed({ ...DEFAULT_SETTINGS, language }) })
        ]),
        Layer.provideMerge(inertDbLayer)
    );

const CASES = [
    {
        availability: AVAILABLE,
        language: LanguageEnum.EN,
        supportedLanguages: [LanguageEnum.EN, LanguageEnum.DE],
        expected: FinanceChatModelEnum.APPLE_FOUNDATION
    },
    {
        availability: AVAILABLE,
        language: LanguageEnum.UK,
        supportedLanguages: [LanguageEnum.EN, LanguageEnum.DE],
        expected: FinanceChatModelEnum.QWEN_1_7B
    },
    {
        availability: NOT_ENABLED,
        language: LanguageEnum.EN,
        supportedLanguages: [LanguageEnum.EN],
        expected: FinanceChatModelEnum.QWEN_1_7B
    }
];

describe('FinanceChatModelRecommendationService', () => {
    for (const { availability, language, supportedLanguages, expected } of CASES) {
        it.effect(`recommends ${expected} for ${availability.status} and ${language}`, () =>
            Effect.gen(function* () {
                const service = yield* FinanceChatModelRecommendationService;

                expect(yield* service.recommend).toBe(expected);
            }).pipe(Effect.provide(layerFor(availability, language, supportedLanguages)))
        );
    }
});
