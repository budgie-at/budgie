import type { FinanceChatScope } from './finance-chat-scope.type';

export type FinanceChatTurnInterface = FinanceChatScope & {
    readonly question: string;
};
