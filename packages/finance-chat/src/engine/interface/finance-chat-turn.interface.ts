import type { FinanceChatSourceInterface } from './finance-chat-source.interface';

export interface FinanceChatTurnInterface {
    readonly question: string;
    readonly answer: string;
    readonly sources: readonly FinanceChatSourceInterface[];
}
