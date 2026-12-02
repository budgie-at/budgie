import type { FinanceRecurringSummaryInterface } from './finance-recurring-summary.interface';
import type { RecurringSeriesListItemInterface } from '@budgie/recurring';

export interface RecurringChargesInterface {
    readonly charges: readonly RecurringSeriesListItemInterface[];
    readonly summary: FinanceRecurringSummaryInterface;
}
