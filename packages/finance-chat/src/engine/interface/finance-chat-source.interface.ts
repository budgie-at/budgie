import type { FinanceChatToolEnum } from '../enum/finance-chat-tool.enum';

export interface FinanceChatSourceInterface {
    readonly tool: FinanceChatToolEnum;
    readonly resolvedPeriod: string | null;
    readonly resolvedNames: readonly string[];
}
