import type { FinanceSpendingScopeInterface } from './finance-spending-scope.interface';

export interface FinanceChatTurnInterface {
    readonly question: string;
    readonly answer: string;
    readonly spendingScope?: FinanceSpendingScopeInterface;
}
