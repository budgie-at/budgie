import type { AiModelDownloadStatusEnum } from '../../ai/enum/ai-model-download-status.enum';
import type { AiSubsystemStatusEnum } from '../../ai/enum/ai-subsystem-status.enum';
import type { FinanceChatAppleAvailabilityInterface } from './finance-chat-apple-availability.interface';
import type { FinanceChatModelEnum } from '@budgie/contracts';

export interface FinanceChatReadinessInputInterface {
    readonly isAiChatEnabled: boolean;
    readonly model: FinanceChatModelEnum;
    readonly chatStatus: AiSubsystemStatusEnum;
    readonly downloadStatus: AiModelDownloadStatusEnum;
    readonly appleAvailability: FinanceChatAppleAvailabilityInterface;
}
