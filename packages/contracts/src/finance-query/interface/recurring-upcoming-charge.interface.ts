export interface RecurringUpcomingChargeInterface {
    readonly date: Date;
    readonly title: string;
    readonly amount: number;
    readonly hasRate: boolean;
}
