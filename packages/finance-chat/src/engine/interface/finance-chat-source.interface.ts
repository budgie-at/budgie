import type { FinanceChatToolEnum } from '../enum/finance-chat-tool.enum';
import type { DateRangeInterface } from '@budgie/contracts';

export interface FinanceChatSourceInterface {
    readonly tool: FinanceChatToolEnum;
    readonly resolvedPeriod: string | null;
    readonly periods: readonly DateRangeInterface[];
    readonly resolvedNames: readonly string[];
}
