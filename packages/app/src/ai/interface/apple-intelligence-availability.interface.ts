import type { AiModelUnavailableReasonEnum } from '@budgie/contracts';

export interface AppleIntelligenceAvailabilityInterface {
    readonly isAvailable: boolean;
    readonly isLanguageSupported: boolean;
    readonly reason: AiModelUnavailableReasonEnum | null;
}
