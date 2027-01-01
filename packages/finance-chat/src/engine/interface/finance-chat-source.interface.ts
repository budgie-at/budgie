import type { FinanceChatToolEnum } from '../enum/finance-chat-tool.enum';
import type { FinanceChatVisual } from './finance-chat-visual.type';
import type { FinanceSpendingScopeInterface } from './finance-spending-scope.interface';
import type { DateRangeInterface } from '@budgie/contracts';

export interface FinanceChatSourceInterface {
    readonly tool: FinanceChatToolEnum;
    readonly resolvedPeriod: string | null;
    readonly periods: readonly DateRangeInterface[];
    readonly resolvedNames: readonly string[];
    readonly visual: FinanceChatVisual | null;
    readonly spendingScope?: FinanceSpendingScopeInterface;
}
