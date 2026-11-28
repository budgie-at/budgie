import { FinanceChatModelEnum } from '@budgie/contracts';

import type { FinanceChatAppleAvailabilityInterface } from '../interface/finance-chat-apple-availability.interface';

export const isFinanceChatModelUsable = (model: FinanceChatModelEnum, appleAvailability: FinanceChatAppleAvailabilityInterface): boolean =>
    model === FinanceChatModelEnum.QWEN_1_7B || (appleAvailability.isAvailable && appleAvailability.isLanguageSupported);
