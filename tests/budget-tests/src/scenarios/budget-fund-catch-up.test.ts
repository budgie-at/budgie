import { BudgetPeriodCloseService, BudgetPeriodSnapshotRepository, BudgetSinkingFundRepository } from '@budgie/budget';
import { AccountTypeEnum, InstrumentTypeEnum } from '@budgie/contracts';
import { expect, layer } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { HISTORY_NOW, seedCategorizedExpense, seedInsuranceFund, seedMonthSnapshot, TestLayer, testSeedService, units } from '../harness';

layer(TestLayer)('catch-up close covers spend with funds accumulated earlier in the run', it => {
    it.effect('takes a paid bill out of its fund when the first close rebuilds the history', () =>
        Effect.gen(function* () {
            const { account, budget, insurance } = yield* seedInsuranceFund(true, { repeatEveryMonths: 12 });

            yield* Effect.forEach(
                [
                    { monthIndex: 0, amount: 50 },
                    { monthIndex: 2, amount: 400 }
                ],
                ({ monthIndex, amount }) =>
                    seedCategorizedExpense({
                        accountId: account.id,
                        categoryId: insurance.id,
                        operatedAt: new Date(2026, monthIndex, 10, 12),
                        amount: units(amount),
                        externalId: `insurance-${monthIndex}`
                    }),
                { discard: true }
            );

            yield* Effect.flatMap(BudgetPeriodCloseService, closeService => closeService.closeDuePeriods(HISTORY_NOW));

            const snapshots = yield* Effect.flatMap(BudgetPeriodSnapshotRepository, snapshotRepository =>
                snapshotRepository.findRecent(budget.id, 6)
            );
            const march = snapshots.find(snapshot => snapshot.periodStart.getTime() === new Date(2026, 2, 1).getTime());
            const [rolled] = yield* Effect.flatMap(BudgetSinkingFundRepository, fundRepository => fundRepository.getByBudget(budget.id));

            expect(march?.isReconstructed).toBe(true);
            expect(march?.categories[0]?.fundCovered).toBe(units(400));
            expect(rolled.fundedAmount).toBe(units(200));
            expect(rolled.dueAt).toEqual(new Date(2027, 2, 20));
        })
    );

    it.effect('leaves a fund untouched by a payment without an exchange rate', () =>
        Effect.gen(function* () {
            const { budget, insurance } = yield* seedInsuranceFund(true, { repeatEveryMonths: 12 });
            const unrated = yield* testSeedService.instrument({
                code: 'UNRATED_FUND',
                name: 'Unrated',
                symbol: 'U',
                type: InstrumentTypeEnum.FIAT
            });
            const unratedAccount = yield* testSeedService.account({ type: AccountTypeEnum.BANK_SYNC, instrumentId: unrated.id });

            yield* Effect.forEach(
                [0, 2],
                monthIndex =>
                    seedCategorizedExpense({
                        accountId: unratedAccount.id,
                        categoryId: insurance.id,
                        operatedAt: new Date(2026, monthIndex, 10, 12),
                        amount: units(400),
                        externalId: `unrated-${monthIndex}`
                    }),
                { discard: true }
            );

            yield* Effect.flatMap(BudgetPeriodCloseService, closeService => closeService.closeDuePeriods(HISTORY_NOW));

            const [rolled] = yield* Effect.flatMap(BudgetSinkingFundRepository, fundRepository => fundRepository.getByBudget(budget.id));

            expect(rolled.fundedAmount).toBe(units(600));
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
