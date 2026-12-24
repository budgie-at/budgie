import { BudgetRolloverModeEnum, RecurringCadenceUnitEnum, RecurringSeriesKindEnum, convertToMicroUnits } from '@budgie/contracts';
import { RecurringService } from '@budgie/recurring';
import * as Effect from 'effect/Effect';

import { seed } from '../seed/seed';

import { createFinanceBudget } from './create-finance-budget';
import { earn } from './earn';
import { juneAt } from './june-at';
import { seedEuroHryvniaAccounts } from './seed-euro-hryvnia-accounts';
import { spend } from './spend';

export const seedFinanceSnapshotFixture = Effect.fnUntraced(function* () {
    const { euro, hryvnia, euroAccount, hryvniaAccount } = yield* seedEuroHryvniaAccounts();
    const food = yield* seed.category('Food');
    const transport = yield* seed.category('Transport');
    const recurringService = yield* RecurringService;

    yield* earn(euroAccount.id, 3000, 'ACME SALARY', new Date(2026, 4, 1, 12));
    yield* earn(euroAccount.id, 3000, 'ACME SALARY', juneAt(1));
    yield* spend(euroAccount.id, 200, 'Silpo', new Date(2026, 4, 12, 12), { categoryId: food.id });
    yield* spend(euroAccount.id, 60, 'Metro', new Date(2026, 4, 20, 12), { categoryId: transport.id });
    yield* spend(euroAccount.id, 120, 'Silpo', juneAt(5), { categoryId: food.id });
    yield* spend(euroAccount.id, 40, 'Metro', juneAt(9), { categoryId: transport.id });
    yield* spend(hryvniaAccount.id, 500, 'Market', juneAt(11), { categoryId: food.id });

    const budget = yield* createFinanceBudget(euro.id, {
        overallLimit: convertToMicroUnits(1000),
        categoryLimits: [{ categoryId: food.id, limitAmount: convertToMicroUnits(400), rolloverMode: BudgetRolloverModeEnum.NONE }]
    });

    yield* recurringService.createManual({
        kind: RecurringSeriesKindEnum.EXPENSE,
        title: 'NETFLIX',
        amount: convertToMicroUnits(12),
        instrumentId: euro.id,
        cadenceUnit: RecurringCadenceUnitEnum.MONTH,
        cadenceInterval: 1,
        anchorDate: new Date(2026, 4, 18),
        categoryId: transport.id,
        accountId: euroAccount.id
    });

    return { euro, hryvnia, euroAccount, hryvniaAccount, food, transport, budget };
});
