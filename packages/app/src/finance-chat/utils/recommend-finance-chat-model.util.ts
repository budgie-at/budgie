import { AiLanguageModelEnum } from '@budgie/contracts';

import type { FinanceChatAppleAvailabilityInterface } from '../interface/finance-chat-apple-availability.interface';

export const recommendFinanceChatModel = (
    appleAvailability: Pick<FinanceChatAppleAvailabilityInterface, 'isAvailable' | 'isLanguageSupported'>
): AiLanguageModelEnum =>
    appleAvailability.isAvailable && appleAvailability.isLanguageSupported
        ? AiLanguageModelEnum.APPLE_FOUNDATION
        : AiLanguageModelEnum.QWEN_1_7B;
