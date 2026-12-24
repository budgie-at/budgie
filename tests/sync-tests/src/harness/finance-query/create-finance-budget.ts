import { BudgetService } from '@budgie/budget';
import { BudgetPeriodEnum, convertToMicroUnits } from '@budgie/contracts';
import * as Effect from 'effect/Effect';

import type { BudgetCreateInputInterface } from '@budgie/budget';

export const createFinanceBudget = (instrumentId: number, overrides: Partial<BudgetCreateInputInterface> = {}) =>
    Effect.flatMap(BudgetService, budgetService =>
        budgetService.createBudget({
            name: 'Test budget',
            period: BudgetPeriodEnum.MONTHLY,
            periodStartDay: 1,
            useLastDayOfMonth: false,
            overallLimit: convertToMicroUnits(1000),
            otherLimit: 0,
            instrumentId,
            categoryLimits: [],
            ...overrides
        })
    );
