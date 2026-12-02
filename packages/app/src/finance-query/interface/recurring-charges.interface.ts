import type { RecurringSummaryInterface } from '../../recurring/interface/recurring-summary.interface';
import type { RecurringSeriesListItemInterface } from '@budgie/recurring';

export interface RecurringChargesInterface {
    readonly charges: readonly RecurringSeriesListItemInterface[];
    readonly summary: RecurringSummaryInterface;
}
