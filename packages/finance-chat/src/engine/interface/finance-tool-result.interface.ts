import type { FinanceChatVisual } from './finance-chat-visual.type';
import type { FinanceToolFieldInterface } from './finance-tool-field.interface';
import type { FinanceSpendingScopeInterface } from './finance-spending-scope.interface';
import type { BudgetPaceStatusEnum } from '@budgie/budget';
import type { DateRangeInterface } from '@budgie/contracts';

export interface FinanceToolResultInterface {
    readonly budgetPace?: BudgetPaceStatusEnum;
    readonly topCategoryShare?: number;
    readonly summary: readonly FinanceToolFieldInterface[];
    readonly rows: readonly (readonly FinanceToolFieldInterface[])[];
    readonly resolvedPeriod: string | null;
    readonly periods: readonly DateRangeInterface[];
    readonly resolvedNames: readonly string[];
    readonly note: string | null;
    readonly visual: FinanceChatVisual | null;
    readonly spendingScope?: FinanceSpendingScopeInterface;
}
