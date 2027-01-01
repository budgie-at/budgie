export interface FinanceChatVisualAmountInterface {
    readonly title: string | null;
    readonly amount: number;
    readonly dueDate?: Date;
    readonly limit: number | null;
}
