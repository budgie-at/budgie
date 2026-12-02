import { AiLanguageModelEnum } from '@budgie/contracts';

import { FinanceChatChoiceReasonEnum } from '../enum/finance-chat-choice-reason.enum';

import { isFinanceChatAppleOffered } from './is-finance-chat-apple-offered.util';

import type { FinanceChatAppleAvailabilityInterface } from '../interface/finance-chat-apple-availability.interface';

export const getFinanceChatChoiceReason = (
    model: AiLanguageModelEnum,
    appleAvailability: FinanceChatAppleAvailabilityInterface
): FinanceChatChoiceReasonEnum | null => {
    if (model === AiLanguageModelEnum.APPLE_FOUNDATION) {
        return null;
    }

    if (!isFinanceChatAppleOffered(appleAvailability)) {
        return null;
    }

    if (!appleAvailability.isAvailable) {
        return FinanceChatChoiceReasonEnum.LITE_APPLE_UNAVAILABLE;
    }

    if (!appleAvailability.isLanguageSupported) {
        return FinanceChatChoiceReasonEnum.LITE_LANGUAGE_UNSUPPORTED;
    }

    return FinanceChatChoiceReasonEnum.LITE_SELECTED;
};
