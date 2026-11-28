import { FinanceChatModelEnum } from '@budgie/contracts';

import { FinanceChatChoiceReasonEnum } from '../enum/finance-chat-choice-reason.enum';

import type { FinanceChatAppleAvailabilityInterface } from '../interface/finance-chat-apple-availability.interface';

export const getFinanceChatChoiceReason = (
    model: FinanceChatModelEnum,
    appleAvailability: FinanceChatAppleAvailabilityInterface
): FinanceChatChoiceReasonEnum => {
    if (model === FinanceChatModelEnum.APPLE_FOUNDATION) {
        return FinanceChatChoiceReasonEnum.APPLE_FASTEST;
    }

    if (!appleAvailability.isAvailable) {
        return FinanceChatChoiceReasonEnum.LITE_APPLE_UNAVAILABLE;
    }

    if (!appleAvailability.isLanguageSupported) {
        return FinanceChatChoiceReasonEnum.LITE_LANGUAGE_UNSUPPORTED;
    }

    return FinanceChatChoiceReasonEnum.LITE_SELECTED;
};
