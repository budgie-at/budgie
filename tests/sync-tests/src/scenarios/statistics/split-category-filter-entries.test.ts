import { SpendingQueryService } from '@app/finance-query/service/spending-query.service';
import {
    ACCOUNT_DELETED_TRANSFER_CATEGORY_ID,
    DEFAULT_TRANSACTION_FILTER,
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
import { and, eq, sql } from 'drizzle-orm';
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

const LEDGER_STATISTICS = [
    { statistics: 'as shipped', payments: 0, categoryCount: 0 },
    { statistics: 'from 20 uncategorised payments', payments: 20, categoryCount: 0 },
    { statistics: 'from 60 uncategorised payments', payments: 60, categoryCount: 0 },
    { statistics: 'from 20 payments in 8 categories', payments: 20, categoryCount: 8 },
    { statistics: 'from 38 payments in 38 categories', payments: 38, categoryCount: 38 }
];

const MAY_RANGE = { from: new Date(2026, 4, 1), to: new Date(2026, 4, 31, 23, 59, 59, 999) };

const analyzeSmallLedger = Effect.fnUntraced(function* (payments: number, categoryCount: number) {
    if (payments === 0) {
        return;
    }

    const account = yield* seed.account({ title: 'Cash' });
    const tag = yield* seed.tag('Small');
    const categories = yield* Effect.forEach(Array.from({ length: categoryCount }), (_, index) => seed.category(`Small ${index}`));

    yield* Effect.forEach(Array.from({ length: payments }), (_, index) =>
        Effect.gen(function* () {
            const categoryId = categories[index % categoryCount]?.id ?? null;
            const payment = yield* spend(account.id, 1, 'Kiosk', juneAt(1), { categoryId });

            if (categoryCount > 0 && index % 3 === 0) {
                yield* seed.transactionTag(payment.id, tag.id);
            }
        })
    );
    yield* testDb.run(sql`ANALYZE`);
});

const isRepeatedRead = (detail: string, index: number) =>
    detail.includes('REUSE LIST SUBQUERY') || (index > 0 && /^(?:SCAN|SEARCH) transactions\b/u.test(detail) && !detail.includes('rowid=?'));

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

    it.effect('totals only the tagged payments of one category and only their entries', () =>
        Effect.gen(function* () {
            const statisticsRepository = yield* StatisticsRepository;
            const { accountId, foodId } = yield* seedSplitExpense();
            const matching = yield* seed.tag('Matching');
            const unused = yield* seed.tag('Unused');
            const tagged = yield* spend(accountId, 25, 'Bakery', juneAt(4), { categoryId: foodId });
            yield* seed.transactionTag(tagged.id, matching.id);

            const readExpense = Effect.fnUntraced(function* (tagId: number) {
                const filters = { ...JUNE_FILTERS, categoryIds: [foodId], tagIds: [tagId] };
                const [totals] = yield* statisticsRepository.getTotalIncomeAndExpenseQuery(filters, DEFAULT_INSTRUMENT_ID);
                const [comparison] = yield* statisticsRepository.getPeriodComparisonIncomeAndExpenseQuery(
                    filters,
                    MAY_RANGE,
                    DEFAULT_INSTRUMENT_ID
                );

                return [totals.expense, comparison.currentExpense, comparison.previousExpense];
            });

            expect(yield* readExpense(matching.id)).toEqual([convertToMicroUnits(25), convertToMicroUnits(25), 0]);
            expect(yield* readExpense(unused.id)).toEqual([0, 0, 0]);
        }).pipe(Effect.provide(TestLayer))
    );

    LEDGER_STATISTICS.forEach(({ statistics, payments, categoryCount }) => {
        it.effect(`reads the ledger once for one category with statistics ${statistics}`, () =>
            Effect.gen(function* () {
                const statisticsRepository = yield* StatisticsRepository;

                yield* analyzeSmallLedger(payments, categoryCount);

                const { foodId } = yield* seedSplitExpense();
                const tag = yield* seed.tag('Weekly');
                const categoryOnly = { ...DEFAULT_TRANSACTION_FILTER, categoryIds: [foodId] };
                const tagged = { ...categoryOnly, tagIds: [tag.id] };
                const filterCases = [
                    categoryOnly,
                    tagged,
                    { ...tagged, amount: { from: 1, to: 1000 } },
                    { ...JUNE_FILTERS, categoryIds: [foodId] },
                    { ...JUNE_FILTERS, categoryIds: [foodId], tagIds: [tag.id] }
                ];

                const plans = yield* Effect.all(
                    filterCases.flatMap(filters => [
                        explainQueryPlan(statisticsRepository.getTotalIncomeAndExpenseQuery(filters, DEFAULT_INSTRUMENT_ID)),
                        explainQueryPlan(
                            statisticsRepository.getPeriodComparisonIncomeAndExpenseQuery(filters, MAY_RANGE, DEFAULT_INSTRUMENT_ID)
                        )
                    ])
                );

                expect(plans.map(plan => plan.filter(isRepeatedRead))).toEqual(plans.map(() => []));
            }).pipe(Effect.provide(TestLayer))
        );
    });
});
