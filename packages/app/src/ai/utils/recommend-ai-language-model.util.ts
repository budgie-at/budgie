import { AiLanguageModelEnum } from '@budgie/contracts';

import type { AppleIntelligenceAvailabilityInterface } from '../interface/apple-intelligence-availability.interface';

export const recommendAiLanguageModel = (
    appleAvailability: Pick<AppleIntelligenceAvailabilityInterface, 'isAvailable' | 'isLanguageSupported'>
): AiLanguageModelEnum =>
    appleAvailability.isAvailable && appleAvailability.isLanguageSupported
        ? AiLanguageModelEnum.APPLE_FOUNDATION
        : AiLanguageModelEnum.QWEN_1_7B;
