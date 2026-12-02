import { SpendingQueryService } from '@app/finance-query/service/spending-query.service';
import { LanguageEnum, StatisticsRepository, convertToMicroUnits } from '@budgie/contracts';
import { SpendingKindEnum } from '@budgie/finance-chat';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { DEFAULT_INSTRUMENT_ID, JUNE_FILTERS, juneAt, seed, TestLayer } from '../../harness';

describe('category filter on a split transaction', () => {
    it.effect('sums only the entries of the selected category in the totals and the breakdowns', () =>
        Effect.gen(function* () {
            const statisticsRepository = yield* StatisticsRepository;
            const spendingQueryService = yield* SpendingQueryService;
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

            const filters = { ...JUNE_FILTERS, categoryIds: [food.id] };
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
                { id: food.id, amount: convertToMicroUnits(60) }
            ]);
            expect(spendingTotals.expense).toBe(convertToMicroUnits(60));
            expect(spendingGroups.map(({ id, amount }) => ({ id, amount }))).toEqual([{ id: food.id, amount: convertToMicroUnits(60) }]);
        }).pipe(Effect.provide(TestLayer))
    );
});
