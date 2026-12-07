import { AiLanguageModelEnum } from '@budgie/contracts';

import { isAppleIntelligenceOffered } from '../../ai/utils/is-apple-intelligence-offered.util';
import { FinanceChatChoiceReasonEnum } from '../enum/finance-chat-choice-reason.enum';

import type { AppleIntelligenceAvailabilityInterface } from '../../ai/interface/apple-intelligence-availability.interface';

export const getFinanceChatChoiceReason = (
    model: AiLanguageModelEnum,
    appleAvailability: AppleIntelligenceAvailabilityInterface
): FinanceChatChoiceReasonEnum | null => {
    if (model === AiLanguageModelEnum.APPLE_FOUNDATION) {
        return null;
    }

    if (!isAppleIntelligenceOffered(appleAvailability)) {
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
