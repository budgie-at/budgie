import { AiLanguageModelEnum } from '@budgie/contracts';

import { isAiLanguageModelUsable } from './is-ai-language-model-usable.util';

import type { AppleIntelligenceAvailabilityInterface } from '../interface/apple-intelligence-availability.interface';

export const getAiLanguageModelOrder = (appleAvailability: AppleIntelligenceAvailabilityInterface): readonly AiLanguageModelEnum[] =>
    isAiLanguageModelUsable(AiLanguageModelEnum.APPLE_FOUNDATION, appleAvailability)
        ? [AiLanguageModelEnum.APPLE_FOUNDATION, AiLanguageModelEnum.QWEN_1_7B]
        : [AiLanguageModelEnum.QWEN_1_7B, AiLanguageModelEnum.APPLE_FOUNDATION];
