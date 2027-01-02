import type { FinanceChatToolEnum } from '../enum/finance-chat-tool.enum';
import type { FinanceInsightKindEnum } from '../enum/finance-insight-kind.enum';
import type { FinanceChatVisual } from './finance-chat-visual.type';
import type { FinanceChatScope } from './finance-chat-scope.type';
import type { DateRangeInterface } from '@budgie/contracts';

export type FinanceChatSourceInterface = FinanceChatScope & {
    readonly tool: FinanceChatToolEnum;
    readonly resolvedPeriod: string | null;
    readonly periods: readonly DateRangeInterface[];
    readonly resolvedNames: readonly string[];
    readonly table?: boolean;
    readonly visual: FinanceChatVisual | null;
    readonly insightKind?: FinanceInsightKindEnum;
};
