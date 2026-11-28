import { AiModelDownloadStatusEnum } from '../../ai/enum/ai-model-download-status.enum';
import { FinanceChatReadinessEnum } from '../enum/finance-chat-readiness.enum';

export const FINANCE_CHAT_READINESS_BY_DOWNLOAD_STATUS: Record<AiModelDownloadStatusEnum, FinanceChatReadinessEnum> = {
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
