import type { FINANCE_INSIGHT_FACTS } from '../constant/finance-insight-facts.constant';
import type { FinanceChatScope } from './finance-chat-scope.type';
import type { FinanceChatVisual } from './finance-chat-visual.type';
import type { FinanceToolFieldInterface } from './finance-tool-field.interface';
import type { BudgetPaceStatusEnum } from '@budgie/budget';
import type { DateRangeInterface } from '@budgie/contracts';
import type * as Schema from 'effect/Schema';

export type FinanceToolResultInterface = FinanceChatScope & {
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
    readonly [FINANCE_INSIGHT_FACTS]?: Schema.JsonObject;
};
