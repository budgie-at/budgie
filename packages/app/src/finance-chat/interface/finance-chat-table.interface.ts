import type { FinanceChatTableRowInterface } from './finance-chat-table-row.interface';

export interface FinanceChatTableInterface {
    readonly headers: readonly string[];
    readonly rows: readonly FinanceChatTableRowInterface[];
}
