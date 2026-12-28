import { computePeriodWindow } from '@budgie/budget';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';

import { isDefined } from '@rnw-community/shared';

import type { BudgetRepository, BudgetPeriodCloseService } from '@budgie/budget';
import type { MonobankSyncService } from '@budgie/sync';

export const closeCoveredBudgetPeriods = Effect.fnUntraced(function* (
    budgets: Pick<BudgetRepository['Service'], 'findMain'>,
    isCaughtUp: MonobankSyncService['Service']['isCaughtUp'],
    periods: Pick<BudgetPeriodCloseService['Service'], 'closeDuePeriods'>
) {
    const budget = yield* budgets.findMain;
    const now = yield* DateTime.nowAsDate;
    const since = isDefined(budget) ? computePeriodWindow(budget, now).periodStart : now;
    if (yield* isCaughtUp(since)) {
        yield* periods.closeDuePeriods(now);
    }
});
