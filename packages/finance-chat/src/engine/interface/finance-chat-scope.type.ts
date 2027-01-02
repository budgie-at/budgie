import type { FinanceInsightScopeInterface } from './finance-insight-scope.interface';
import type { FinanceSpendingScopeInterface } from './finance-spending-scope.interface';

export type FinanceChatScope =
    | { readonly spendingScope?: FinanceSpendingScopeInterface; readonly insightScope?: never }
    | { readonly spendingScope?: never; readonly insightScope?: FinanceInsightScopeInterface };
