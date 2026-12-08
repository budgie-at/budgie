import { AiLanguageModelEnum } from '@budgie/contracts';

import type { AppleIntelligenceAvailabilityInterface } from '../../ai/interface/apple-intelligence-availability.interface';

export const isFinanceChatModelUsable = (model: AiLanguageModelEnum, appleAvailability: AppleIntelligenceAvailabilityInterface): boolean =>
    model === AiLanguageModelEnum.QWEN_1_7B || appleAvailability.isAvailable;
