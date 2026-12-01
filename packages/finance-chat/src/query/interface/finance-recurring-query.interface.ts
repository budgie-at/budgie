import type { RecurringChargesInterface } from './recurring-charges.interface';
import type { RecurringUpcomingChargeInterface } from './recurring-upcoming-charge.interface';
import type { Db, DbError } from '@budgie/contracts';
import type * as Effect from 'effect/Effect';

export interface FinanceRecurringQueryInterface {
    readonly upcoming: (now: Date, days: number) => Effect.Effect<readonly RecurringUpcomingChargeInterface[], DbError, Db>;
    readonly charges: (now: Date) => Effect.Effect<RecurringChargesInterface, DbError, Db>;
}
