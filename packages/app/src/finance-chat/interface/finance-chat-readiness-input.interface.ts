import type { AiModelDownloadStatusEnum } from '../../ai/enum/ai-model-download-status.enum';
import type { AiSubsystemStatusEnum } from '../../ai/enum/ai-subsystem-status.enum';
import type { AppleIntelligenceAvailabilityInterface } from '../../ai/interface/apple-intelligence-availability.interface';
import type { AiLanguageModelEnum } from '@budgie/contracts';

export interface FinanceChatReadinessInputInterface {
    readonly isAiChatEnabled: boolean;
    readonly model: AiLanguageModelEnum;
    readonly chatStatus: AiSubsystemStatusEnum;
    readonly downloadStatus: AiModelDownloadStatusEnum;
    readonly isChatModelDownloaded: boolean;
    readonly isChatModelStartOverdue: boolean;
    readonly appleAvailability: AppleIntelligenceAvailabilityInterface;
}
