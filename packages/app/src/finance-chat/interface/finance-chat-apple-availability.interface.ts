import type { ChatModelUnavailableReasonEnum } from '@budgie/ai';

export interface FinanceChatAppleAvailabilityInterface {
    readonly isAvailable: boolean;
    readonly isLanguageSupported: boolean;
    readonly reason: ChatModelUnavailableReasonEnum | null;
}
