import { AiLanguageModelEnum } from '@budgie/contracts';

import type { FinanceChatAppleAvailabilityInterface } from '../interface/finance-chat-apple-availability.interface';

export const isFinanceChatModelUsable = (model: AiLanguageModelEnum, appleAvailability: FinanceChatAppleAvailabilityInterface): boolean =>
    model === AiLanguageModelEnum.QWEN_1_7B || (appleAvailability.isAvailable && appleAvailability.isLanguageSupported);
