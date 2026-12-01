import type { ChatModelUnavailableReasonEnum } from '@budgie/finance-chat';

export interface FinanceChatAppleAvailabilityInterface {
    readonly isAvailable: boolean;
    readonly isLanguageSupported: boolean;
    readonly reason: ChatModelUnavailableReasonEnum | null;
}
