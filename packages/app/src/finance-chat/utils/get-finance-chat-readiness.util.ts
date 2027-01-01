import { AiLanguageModelEnum } from '@budgie/contracts';

import { AiModelDownloadStatusEnum } from '../../ai/enum/ai-model-download-status.enum';
import { AiSubsystemStatusEnum } from '../../ai/enum/ai-subsystem-status.enum';
import { FinanceChatReadinessEnum } from '../enum/finance-chat-readiness.enum';

import { isFinanceChatModelUsable } from './is-finance-chat-model-usable.util';

import type { FinanceChatReadinessInputInterface } from '../interface/finance-chat-readiness-input.interface';

const FINANCE_CHAT_READINESS_BY_DOWNLOAD_STATUS: Record<AiModelDownloadStatusEnum, FinanceChatReadinessEnum> = {
    [AiModelDownloadStatusEnum.DISABLED]: FinanceChatReadinessEnum.MODEL_NOT_DOWNLOADED,
    [AiModelDownloadStatusEnum.NOT_STARTED]: FinanceChatReadinessEnum.MODEL_NOT_DOWNLOADED,
    [AiModelDownloadStatusEnum.DOWNLOADING]: FinanceChatReadinessEnum.MODEL_DOWNLOADING,
    [AiModelDownloadStatusEnum.PAUSED]: FinanceChatReadinessEnum.MODEL_DOWNLOADING,
    [AiModelDownloadStatusEnum.WAITING_FOR_WIFI]: FinanceChatReadinessEnum.MODEL_DOWNLOADING,
    [AiModelDownloadStatusEnum.WAITING_FOR_NETWORK]: FinanceChatReadinessEnum.MODEL_DOWNLOADING,
    [AiModelDownloadStatusEnum.NEEDS_SPACE]: FinanceChatReadinessEnum.MODEL_NOT_DOWNLOADED,
    [AiModelDownloadStatusEnum.DAMAGED]: FinanceChatReadinessEnum.MODEL_NOT_DOWNLOADED,
    [AiModelDownloadStatusEnum.FAILED]: FinanceChatReadinessEnum.MODEL_NOT_DOWNLOADED,
    [AiModelDownloadStatusEnum.READY]: FinanceChatReadinessEnum.MODEL_LOADING
};

export const getFinanceChatReadiness = (input: FinanceChatReadinessInputInterface): FinanceChatReadinessEnum => {
    if (!input.isAiChatEnabled) {
        return FinanceChatReadinessEnum.CHAT_DISABLED;
    }

    if (input.model === AiLanguageModelEnum.APPLE_FOUNDATION) {
        return isFinanceChatModelUsable(input.model, input.appleAvailability)
            ? FinanceChatReadinessEnum.READY
            : FinanceChatReadinessEnum.APPLE_UNAVAILABLE;
    }

    if (input.chatStatus === AiSubsystemStatusEnum.READY) {
        return FinanceChatReadinessEnum.READY;
    }

    if (input.chatStatus === AiSubsystemStatusEnum.ERROR || input.isChatModelStartOverdue) {
        return FinanceChatReadinessEnum.MODEL_ERROR;
    }

    if (input.isChatModelDownloaded || input.chatStatus === AiSubsystemStatusEnum.INITIALIZING) {
        return FinanceChatReadinessEnum.MODEL_LOADING;
    }

    return FINANCE_CHAT_READINESS_BY_DOWNLOAD_STATUS[input.downloadStatus];
};
