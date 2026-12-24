import { AiLanguageModelEnum } from '@budgie/contracts';

import type { AppleIntelligenceAvailabilityInterface } from '../interface/apple-intelligence-availability.interface';

export const isAiLanguageModelUsable = (model: AiLanguageModelEnum, appleAvailability: AppleIntelligenceAvailabilityInterface): boolean =>
    model === AiLanguageModelEnum.QWEN_1_7B || (appleAvailability.isAvailable && appleAvailability.isLanguageSupported);
