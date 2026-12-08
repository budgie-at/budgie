import { FinanceChatReadinessEnum } from '../enum/finance-chat-readiness.enum';

export const FINANCE_CHAT_DOWNLOAD_READINESS: ReadonlySet<FinanceChatReadinessEnum> = new Set([
    FinanceChatReadinessEnum.MODEL_NOT_DOWNLOADED,
    FinanceChatReadinessEnum.MODEL_DOWNLOADING
]);
