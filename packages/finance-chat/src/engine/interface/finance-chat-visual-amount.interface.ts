export interface FinanceChatVisualAmountInterface {
    readonly title: string;
    readonly amount: number;
    readonly formatted?: string;
    readonly dueDate?: Date;
    readonly limit: number | null;
}
