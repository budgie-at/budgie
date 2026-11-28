import { FinanceChatModelEnum } from '@budgie/contracts';

import { AiSubsystemStatusEnum } from '../../ai/enum/ai-subsystem-status.enum';
import { FINANCE_CHAT_READINESS_BY_DOWNLOAD_STATUS } from '../constant/finance-chat-readiness-by-download-status.constant';
import { FinanceChatReadinessEnum } from '../enum/finance-chat-readiness.enum';

import { isFinanceChatModelUsable } from './is-finance-chat-model-usable.util';

import type { FinanceChatReadinessInputInterface } from '../interface/finance-chat-readiness-input.interface';

export const getFinanceChatReadiness = (input: FinanceChatReadinessInputInterface): FinanceChatReadinessEnum => {
    if (!input.isAiChatEnabled) {
        return FinanceChatReadinessEnum.CHAT_DISABLED;
    }

    if (input.model === FinanceChatModelEnum.APPLE_FOUNDATION) {
        return isFinanceChatModelUsable(input.model, input.appleAvailability)
            ? FinanceChatReadinessEnum.READY
            : FinanceChatReadinessEnum.APPLE_UNAVAILABLE;
    }

    if (input.chatStatus === AiSubsystemStatusEnum.READY) {
        return FinanceChatReadinessEnum.READY;
    }

    if (input.chatStatus === AiSubsystemStatusEnum.ERROR) {
        return FinanceChatReadinessEnum.MODEL_ERROR;
    }

    return FINANCE_CHAT_READINESS_BY_DOWNLOAD_STATUS[input.downloadStatus];
};
