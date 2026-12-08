import type { BudgetStatusInterface } from '@budgie/budget';
import type { Db, DbError } from '@budgie/contracts';
import type * as Effect from 'effect/Effect';

export interface FinanceBudgetStatusQueryInterface {
    readonly main: (now: Date) => Effect.Effect<BudgetStatusInterface | null, DbError, Db>;
    readonly active: (now: Date) => Effect.Effect<readonly BudgetStatusInterface[], DbError, Db>;
}
