import type { FinanceChatTurnInterface } from './finance-chat-turn.interface';

export interface FinanceChatAskInterface {
    readonly history: readonly FinanceChatTurnInterface[];
    readonly question: string;
    readonly today: string;
    readonly baseCurrency: string;
}
