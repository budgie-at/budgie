import { SpendingQueryService } from '@app/finance-query/service/spending-query.service';
import { LanguageEnum, SpendingKindEnum, StatisticsRepository, convertToMicroUnits } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { DEFAULT_INSTRUMENT_ID, explainQueryPlan, JUNE_FILTERS, juneAt, seed, spend, TestLayer } from '../../harness';

const EVERY_AMOUNT = { from: 0, to: 1_000_000 };

const seedSplitExpense = Effect.fnUntraced(function* () {
    const account = yield* seed.account({ title: 'Card' });
    const food = yield* seed.category('Food');
    const household = yield* seed.category('Household');

    yield* seed.manualExpense({
        accountId: account.id,
        amount: convertToMicroUnits(100),
        operatedAt: juneAt(3),
        title: 'Supermarket',
        entries: [
            { amount: convertToMicroUnits(60), categoryId: food.id },
            { amount: convertToMicroUnits(40), categoryId: household.id }
        ]
    });

    return { accountId: account.id, foodId: food.id, householdId: household.id };
});

describe('category filter on a split transaction', () => {
    it.effect('sums only the entries of the selected category in the totals and the breakdowns', () =>
        Effect.gen(function* () {
            const statisticsRepository = yield* StatisticsRepository;
            const spendingQueryService = yield* SpendingQueryService;
            const { foodId } = yield* seedSplitExpense();

            const filters = { ...JUNE_FILTERS, categoryIds: [foodId] };
            const [totals] = yield* statisticsRepository.getTotalIncomeAndExpenseQuery(filters, DEFAULT_INSTRUMENT_ID);
            const breakdown = yield* statisticsRepository.getExpenseByCategoryQuery(filters, DEFAULT_INSTRUMENT_ID, LanguageEnum.EN);
            const spendingTotals = yield* spendingQueryService.totals(filters, DEFAULT_INSTRUMENT_ID);
            const spendingGroups = yield* spendingQueryService.byCategory(
                SpendingKindEnum.EXPENSE,
                filters,
                DEFAULT_INSTRUMENT_ID,
                LanguageEnum.EN
            );

            expect(totals.expense).toBe(convertToMicroUnits(60));
            expect(breakdown.map(({ category, amount }) => ({ id: category?.id, amount }))).toEqual([
                { id: foodId, amount: convertToMicroUnits(60) }
            ]);
            expect(spendingTotals.expense).toBe(convertToMicroUnits(60));
            expect(spendingGroups.map(({ id, amount }) => ({ id, amount }))).toEqual([{ id: foodId, amount: convertToMicroUnits(60) }]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('matches the totals from filtering by transaction id', () =>
        Effect.gen(function* () {
            const statisticsRepository = yield* StatisticsRepository;
            const { accountId, foodId, householdId } = yield* seedSplitExpense();

            yield* spend(accountId, 25, 'Bakery', juneAt(4), { categoryId: foodId });
            yield* spend(accountId, 7, 'Cash', juneAt(5));

            const expected = [
                { categoryIds: [foodId], expense: convertToMicroUnits(85) },
                { categoryIds: [foodId, householdId], expense: convertToMicroUnits(125) },
                { categoryIds: [householdId + 1], expense: 0 }
            ];

            yield* Effect.forEach(expected, ({ categoryIds, expense }) =>
                Effect.gen(function* () {
                    const filters = { ...JUNE_FILTERS, categoryIds };
                    const categoryOnly = yield* statisticsRepository.getTotalIncomeAndExpenseQuery(filters, DEFAULT_INSTRUMENT_ID);
                    const byTransactionId = yield* statisticsRepository.getTotalIncomeAndExpenseQuery(
                        { ...filters, amount: EVERY_AMOUNT },
                        DEFAULT_INSTRUMENT_ID
                    );

                    expect(categoryOnly).toEqual(byTransactionId);
                    expect(categoryOnly).toEqual([{ income: 0, expense }]);
                })
            );
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('avoids rereading category transaction ids for every transaction', () =>
        Effect.gen(function* () {
            const statisticsRepository = yield* StatisticsRepository;
            const { foodId } = yield* seedSplitExpense();

            const plan = yield* explainQueryPlan(
                statisticsRepository.getTotalIncomeAndExpenseQuery({ ...JUNE_FILTERS, categoryIds: [foodId] }, DEFAULT_INSTRUMENT_ID)
            );

            expect(plan.filter(detail => detail.includes('LIST SUBQUERY'))).toEqual([]);
        }).pipe(Effect.provide(TestLayer))
    );
});
