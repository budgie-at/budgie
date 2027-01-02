import type { FinanceHouseholdService } from '../service/finance-household.service';
import type * as Effect from 'effect/Effect';

export type FinanceHousehold = NonNullable<Effect.Success<ReturnType<FinanceHouseholdService['Service']['snapshot']>>>;
