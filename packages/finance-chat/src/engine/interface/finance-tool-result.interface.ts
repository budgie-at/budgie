import type { FinanceBalanceSnapshotInterface } from '../../tool/interface/finance-balance-snapshot.interface';
import type { FinanceChatScope } from './finance-chat-scope.type';
import type { FinanceChatVisual } from './finance-chat-visual.type';
import type { FinanceToolFieldInterface } from './finance-tool-field.interface';
import type { BudgetPaceStatusEnum } from '@budgie/budget';
import type { DateRangeInterface } from '@budgie/contracts';

export type FinanceToolResultInterface = FinanceChatScope & {
    readonly balanceSnapshot?: FinanceBalanceSnapshotInterface;
    readonly budgetPace?: BudgetPaceStatusEnum;
    readonly topCategoryShare?: number;
    readonly summary: readonly FinanceToolFieldInterface[];
    readonly rows: readonly (readonly FinanceToolFieldInterface[])[];
    readonly resolvedPeriod: string | null;
    readonly periods: readonly DateRangeInterface[];
    readonly resolvedNames: readonly string[];
    readonly note: string | null;
    readonly visual: FinanceChatVisual | null;
    readonly insightText?: string;
};
