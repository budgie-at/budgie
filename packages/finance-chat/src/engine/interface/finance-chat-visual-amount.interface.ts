export interface FinanceChatVisualAmountInterface {
    readonly title: string;
    readonly amount: number;
    readonly dueDate?: Date;
    readonly limit: number | null;
}
