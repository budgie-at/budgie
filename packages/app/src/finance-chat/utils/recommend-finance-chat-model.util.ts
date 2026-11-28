import { FinanceChatModelEnum } from '@budgie/contracts';

import type { FinanceChatAppleAvailabilityInterface } from '../interface/finance-chat-apple-availability.interface';

export const recommendFinanceChatModel = (
    appleAvailability: Pick<FinanceChatAppleAvailabilityInterface, 'isAvailable' | 'isLanguageSupported'>
): FinanceChatModelEnum =>
    appleAvailability.isAvailable && appleAvailability.isLanguageSupported
        ? FinanceChatModelEnum.APPLE_FOUNDATION
        : FinanceChatModelEnum.QWEN_1_7B;
