export interface SpendingGroupInterface {
    readonly id: number | null;
    readonly title: string | null;
    readonly amount: number;
    readonly transactionCount: number;
}
