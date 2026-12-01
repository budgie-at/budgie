import type { FinanceChatHistoryMessageInterface } from './finance-chat-history-message.interface';
import type { FinanceChatProfileInterface } from './finance-chat-profile.interface';
import type { FinanceChatToolSpecInterface } from './finance-chat-tool-spec.interface';

export interface FinanceChatRequestInterface {
    readonly instructions: string;
    readonly history: readonly FinanceChatHistoryMessageInterface[];
    readonly question: string;
    readonly tools: readonly FinanceChatToolSpecInterface[];
    readonly profile: FinanceChatProfileInterface;
}
