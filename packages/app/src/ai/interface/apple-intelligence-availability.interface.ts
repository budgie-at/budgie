import type { ChatModelUnavailableReasonEnum } from '@budgie/finance-chat';

export interface AppleIntelligenceAvailabilityInterface {
    readonly isAvailable: boolean;
    readonly isLanguageSupported: boolean;
    readonly reason: ChatModelUnavailableReasonEnum | null;
}
