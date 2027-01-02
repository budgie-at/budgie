import type { FinanceChatScope } from './finance-chat-scope.type';
import type { FinanceChatSourceInterface } from './finance-chat-source.interface';

export type FinanceChatTurnInterface = FinanceChatScope & {
    readonly question: string;
    readonly tableSnapshot?: {
        readonly today: string;
        readonly baseCurrency: string;
        readonly source: FinanceChatSourceInterface;
    };
};
