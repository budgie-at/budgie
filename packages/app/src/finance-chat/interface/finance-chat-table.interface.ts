import type { FinanceChatTableRowInterface } from './finance-chat-table-row.interface';

export interface FinanceChatTableInterface {
    readonly headers: readonly string[];
    readonly mutedHeader: string | null;
    readonly overall: FinanceChatTableRowInterface | null;
    readonly rows: readonly FinanceChatTableRowInterface[];
    readonly total: FinanceChatTableRowInterface | null;
    readonly collapsedTotal: FinanceChatTableRowInterface | null;
}
