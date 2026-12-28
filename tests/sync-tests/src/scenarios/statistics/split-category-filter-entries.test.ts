import { SpendingQueryService } from '@app/finance-query/service/spending-query.service';
import {
    ACCOUNT_DELETED_TRANSFER_CATEGORY_ID,
    LanguageEnum,
    SpendingKindEnum,
    StatisticsRepository,
    TransactionEntityTable,
    TransactionEntryEntityTable,
    TransactionEntryKindEnum,
    TransactionTypeEnum,
    convertToMicroUnits
} from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import { and, eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { DEFAULT_INSTRUMENT_ID, explainQueryPlan, JUNE_FILTERS, juneAt, seed, spend, testDb, TestLayer } from '../../harness';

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

    it.effect('counts only the visible live primary spending entries of the selected category', () =>
        Effect.gen(function* () {
            const statisticsRepository = yield* StatisticsRepository;
            const { accountId, foodId } = yield* seedSplitExpense();
            const spendFood = (categoryId: number) => spend(accountId, 25, 'Bakery', juneAt(4), { categoryId });
            const kept = yield* spendFood(foodId);
            const hiddenTransactions = [
                { deletedAt: juneAt(5) },
                { consolidationParentTransactionId: kept.id },
                { type: TransactionTypeEnum.ADJUSTMENT }
            ];
            const hiddenEntries = [
                { deletedAt: juneAt(5) },
                { kind: TransactionEntryKindEnum.DEBT_SETTLEMENT },
                { originalTransactionId: kept.id }
            ];

            yield* Effect.forEach(hiddenTransactions, change =>
                Effect.flatMap(spendFood(foodId), ({ id }) =>
                    testDb.update(TransactionEntityTable).set(change).where(eq(TransactionEntityTable.id, id))
                )
            );
            yield* Effect.forEach(hiddenEntries, change =>
                Effect.flatMap(
                    seed.manualExpense({
                        accountId,
                        amount: convertToMicroUnits(1025),
                        operatedAt: juneAt(4),
                        entries: [
                            { amount: convertToMicroUnits(25), categoryId: foodId },
                            { amount: convertToMicroUnits(1000), categoryId: foodId }
                        ]
                    }),
                    ({ id }) =>
                        testDb
                            .update(TransactionEntryEntityTable)
                            .set(change)
                            .where(
                                and(
                                    eq(TransactionEntryEntityTable.transactionId, id),
                                    eq(TransactionEntryEntityTable.amount, convertToMicroUnits(1000))
                                )
                            )
                )
            );
            yield* spendFood(ACCOUNT_DELETED_TRANSFER_CATEGORY_ID);

            const filters = { ...JUNE_FILTERS, categoryIds: [foodId, ACCOUNT_DELETED_TRANSFER_CATEGORY_ID] };
            const totals = yield* statisticsRepository.getTotalIncomeAndExpenseQuery(filters, DEFAULT_INSTRUMENT_ID);

            expect(totals).toEqual([{ income: 0, expense: convertToMicroUnits(160) }]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('does not reread the category transaction ids for every transaction', () =>
        Effect.gen(function* () {
            const statisticsRepository = yield* StatisticsRepository;
            const { foodId } = yield* seedSplitExpense();
            const filters = { ...JUNE_FILTERS, categoryIds: [foodId] };

            const plans = yield* Effect.all([
                explainQueryPlan(statisticsRepository.getTotalIncomeAndExpenseQuery(filters, DEFAULT_INSTRUMENT_ID)),
                explainQueryPlan(statisticsRepository.getPeriodComparisonIncomeAndExpenseQuery(filters, null, DEFAULT_INSTRUMENT_ID))
            ]);

            expect(plans.map(plan => plan.filter(detail => detail.includes('REUSE LIST SUBQUERY')))).toEqual([[], []]);
        }).pipe(Effect.provide(TestLayer))
    );
});
