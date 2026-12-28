import { BudgetPeriodCloseService, BudgetPeriodSnapshotRepository, BudgetSinkingFundRepository } from '@budgie/budget';
import { BudgetSinkingFundEntityTable } from '@budgie/contracts';
import { expect, layer } from '@effect/vitest';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import {
    HISTORY_NOW,
    seedCategorizedExpense,
    seedInsuranceFund,
    seedInsurancePayment,
    seedMonthSnapshot,
    testDb,
    TestLayer,
    testSeedService,
    units
} from '../harness';

layer(TestLayer)('catch-up close covers spend with funds accumulated earlier in the run', it => {
    for (const [earlyPayment, februaryDraw] of [
        [0, 0],
        [400, units(200)]
    ]) {
        it.effect(`settles a reconstructed fund once with ${earlyPayment} paid before the due month`, () =>
            Effect.gen(function* () {
                const closeService = yield* BudgetPeriodCloseService;
                const fundRepository = yield* BudgetSinkingFundRepository;
                const snapshotRepository = yield* BudgetPeriodSnapshotRepository;
                const { account, budget, insurance } = yield* seedInsuranceFund(true, { repeatEveryMonths: 12 });
                const payment = (month: number, amount: number) =>
                    seedCategorizedExpense({
                        accountId: account.id,
                        categoryId: insurance.id,
                        operatedAt: new Date(2026, month, 20, 12),
                        amount: units(amount),
                        externalId: `premium-${month}`
                    });

                yield* payment(0, 50);
                if (earlyPayment > 0) {
                    yield* payment(1, earlyPayment);
                }
                yield* seedInsurancePayment(account.id, insurance.id, new Date(2026, 2, 10, 12));

                const firstClose = new Date(2026, 4, 1);

                yield* closeService.closeDuePeriods(firstClose);
                yield* closeService.closeDuePeriods(firstClose);

                const [rolled] = yield* fundRepository.getByBudget(budget.id);
                const [, march, february, january] = yield* snapshotRepository.findRecent(budget.id, 4);

                expect(rolled.fundedAmount).toBe(units(200));
                expect(rolled.dueAt).toEqual(new Date(2027, 2, 20));
                expect(january.overallSpent).toBe(units(50));
                expect(february.categories[0].fundCovered).toBe(februaryDraw);
                expect(march.categories[0].fundCovered).toBe(units(400) - februaryDraw);
                expect(march.overallSpent).toBe(februaryDraw);
                expect(march.isReconstructed).toBe(true);
                expect(march.categories[0].carriedIn).toBe(0);
            })
        );
    }

    it.effect('does not draw a payment twice when a competing fund settles on the next close', () =>
        Effect.gen(function* () {
            const closeService = yield* BudgetPeriodCloseService;
            const fundRepository = yield* BudgetSinkingFundRepository;
            const { account, budget, insurance } = yield* seedInsuranceFund(true, { fundedAmount: units(600), repeatEveryMonths: 12 });
            const earlier = yield* fundRepository.create({
                budgetId: budget.id,
                categoryId: insurance.id,
                name: 'Earlier premium',
                dueAt: new Date(2026, 2, 1),
                targetAmount: units(600),
                fundedAmount: units(600),
                repeatEveryMonths: 12
            });

            yield* testDb
                .update(BudgetSinkingFundEntityTable)
                .set({ createdAt: new Date(2026, 0, 15) })
                .where(eq(BudgetSinkingFundEntityTable.id, earlier.id));
            yield* seedInsurancePayment(account.id, insurance.id, new Date(2026, 2, 10, 12));
            yield* closeService.closeDuePeriods(new Date(2026, 3, 1));
            yield* closeService.closeDuePeriods(new Date(2026, 4, 1));

            const funds = yield* fundRepository.getByBudget(budget.id);

            expect(funds.map(fund => fund.dueAt)).toEqual([new Date(2027, 2, 1), new Date(2027, 2, 20)]);
            expect(funds.reduce((total, fund) => total + fund.fundedAmount, 0)).toBe(units(800));
        })
    );

    it.effect('covers the third period with the contributions of the first two, capped at the spend', () =>
        Effect.gen(function* () {
            const fundRepository = yield* BudgetSinkingFundRepository;
            const { account, budget, insurance } = yield* seedInsuranceFund(false, { repeatEveryMonths: 12 });
            const groceries = yield* testSeedService.category('Groceries');

            yield* Effect.forEach(
                [1, 2],
                monthIndex =>
                    seedCategorizedExpense({
                        accountId: account.id,
                        categoryId: groceries.id,
                        operatedAt: new Date(2026, monthIndex, 10, 12),
                        amount: units(50),
                        externalId: `groceries-${monthIndex}`
                    }),
                { discard: true }
            );
            yield* seedCategorizedExpense({
                accountId: account.id,
                categoryId: insurance.id,
                operatedAt: new Date(2026, 3, 10, 12),
                amount: units(900),
                externalId: 'insurance-april'
            });
            yield* seedMonthSnapshot(budget, new Date(2026, 0, 1), 0);

            yield* Effect.flatMap(BudgetPeriodCloseService, closeService => closeService.closeDuePeriods(HISTORY_NOW));

            const snapshots = yield* Effect.flatMap(BudgetPeriodSnapshotRepository, snapshotRepository =>
                snapshotRepository.findRecent(budget.id, 6)
            );
            const april = snapshots.find(snapshot => snapshot.periodStart.getTime() === new Date(2026, 3, 1).getTime());
            const [rolled] = yield* fundRepository.getByBudget(budget.id);

            expect(april?.otherFundCovered).toBe(units(600));
            expect(april?.overallSpent).toBe(units(300));
            expect(rolled.fundedAmount).toBe(0);
            expect(rolled.dueAt).toEqual(new Date(2027, 2, 20));
        })
    );
});
