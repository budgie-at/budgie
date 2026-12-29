import { BudgetEntityTable, BudgetKindEnum, BudgetPeriodEnum } from '@budgie/contracts';
import * as Effect from 'effect/Effect';

import { testDb } from '../scenario/test-db';

export const seedFamilyBudget = Effect.gen(function* () {
    const [budget] = yield* testDb
        .insert(BudgetEntityTable)
        .values({
            name: 'Family',
            kind: BudgetKindEnum.MAIN,
            period: BudgetPeriodEnum.MONTHLY,
            periodStartDay: 1,
            useLastDayOfMonth: false,
            overallLimit: 100,
            otherLimit: 10,
            instrumentId: 1
        })
        .returning();

    return budget;
});
