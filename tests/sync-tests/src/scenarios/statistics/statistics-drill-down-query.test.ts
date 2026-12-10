import {
    DEFAULT_TRANSACTION_FILTER,
    LanguageEnum,
    StatisticsDrillDownKindEnum,
    StatisticsRepository,
    TransactionEntryEntityTable,
    TransactionEntryTypeEnum,
    TransactionTypeEnum,
    convertToMicroUnits
} from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { DEFAULT_INSTRUMENT_ID, seed, seedEuroHryvniaAccounts, seedStarbucksRefund, spend, testDb, TestLayer } from '../../harness';
import { insertOne } from '../../harness/db/insert-one';

import type { TransactionFilterInterface } from '@budgie/contracts';

const startOfMonth = (date: Date) => new Date(date.getFullYear(), date.getMonth(), 1);
const endOfMonth = (date: Date) => new Date(date.getFullYear(), date.getMonth() + 1, 0, 23, 59, 59, 999);
const subMonths = (date: Date, count: number) => new Date(date.getFullYear(), date.getMonth() - count, 1);

const REFERENCE_MONTH = new Date(2026, 5, 1);
const TREND_MONTHS = Array.from({ length: 6 }, (_, index) => subMonths(REFERENCE_MONTH, 5 - index));
const TREND_BUCKETS = TREND_MONTHS.map(month => ({ from: startOfMonth(month), to: endOfMonth(month) }));

const loadLegacyDrillDown = Effect.fnUntraced(function* (
    kind: StatisticsDrillDownKindEnum,
    entityId: number,
    type: TransactionTypeEnum.INCOME | TransactionTypeEnum.EXPENSE,
    filters: TransactionFilterInterface,
    defaultInstrumentId: number
) {
    const statisticsRepository = yield* StatisticsRepository;
    const isIncome = type === TransactionTypeEnum.INCOME;
    const isCategory = kind === StatisticsDrillDownKindEnum.CATEGORY;
    const findEntity = (scopedFilters: TransactionFilterInterface) => {
        if (isCategory) {
            const categoryFilters = { ...scopedFilters, categoryIds: [entityId] };
            const query = isIncome ? statisticsRepository.getIncomeByCategoryQuery : statisticsRepository.getExpenseByCategoryQuery;

            return Effect.map(query(categoryFilters, defaultInstrumentId, LanguageEnum.EN), rows => {
                const match = rows.find(row => row.category?.id === entityId);

                return { amount: match?.amount ?? 0, transactionCount: match?.transactionCount ?? 0 };
            });
        }

        const tagFilters = { ...scopedFilters, tagIds: [entityId] };
        const query = isIncome ? statisticsRepository.getIncomeByTagQuery : statisticsRepository.getExpenseByTagQuery;

        return Effect.map(query(tagFilters, defaultInstrumentId), rows => {
            const match = rows.find(row => row.tag?.id === entityId);

            return { amount: match?.amount ?? 0, transactionCount: match?.transactionCount ?? 0 };
        });
    };

    const summary = yield* findEntity(filters);
    const trend = yield* Effect.forEach(TREND_MONTHS, month =>
        Effect.map(findEntity({ ...filters, date: { from: startOfMonth(month), to: endOfMonth(month) } }), entity => ({
            month,
            amount: entity.amount
        }))
    );

    return { summary, trend };
});

const loadTargetedDrillDown = Effect.fnUntraced(function* (
    kind: StatisticsDrillDownKindEnum,
    entityId: number,
    type: TransactionTypeEnum.INCOME | TransactionTypeEnum.EXPENSE,
    filters: TransactionFilterInterface,
    defaultInstrumentId: number
) {
    const statisticsRepository = yield* StatisticsRepository;
    const summaryQuery = { kind, entityId, type, filters, defaultInstrumentId };

    const { summaryRows, trendRows } = yield* Effect.all({
        summaryRows: statisticsRepository.getDrillDownSummaryQuery(summaryQuery),
        trendRows: statisticsRepository.getDrillDownTrendQuery({ ...summaryQuery, buckets: TREND_BUCKETS })
    });
    const amountByBucket = new Map(trendRows.map(row => [row.bucket, row.amount]));

    return {
        summary: summaryRows.at(0) ?? { amount: 0, transactionCount: 0 },
        trend: TREND_MONTHS.map((month, index) => ({ month, amount: amountByBucket.get(index) ?? 0 }))
    };
});

describe('statistics drill-down targeted summary and trend queries', () => {
    it.effect('matches legacy per-month breakdown across refunds, multi-currency, empty months, and boundary timestamps', () =>
        Effect.gen(function* () {
            const { euro, euroAccount, hryvniaAccount } = yield* seedEuroHryvniaAccounts();
            const food = yield* seed.category('Food');
            const other = yield* seed.category('Other');
            const salary = yield* seed.category('Salary');
            const januaryStart = startOfMonth(TREND_MONTHS[0]);
            const marchEnd = endOfMonth(TREND_MONTHS[2]);
            const aprilStart = startOfMonth(TREND_MONTHS[3]);
            const juneEnd = endOfMonth(TREND_MONTHS[5]);

            yield* spend(euroAccount.id, 15, 'Cafe', januaryStart, { categoryId: food.id });
            yield* spend(hryvniaAccount.id, 400, 'Groceries', marchEnd, { categoryId: food.id });
            yield* spend(euroAccount.id, 25, 'Snacks', aprilStart, { categoryId: food.id });
            yield* spend(euroAccount.id, 50, 'Hardware', juneEnd, { categoryId: other.id });
            yield* spend(euroAccount.id, 300, 'Payroll', januaryStart, { type: TransactionTypeEnum.INCOME, categoryId: salary.id });
            yield* spend(hryvniaAccount.id, 2000, 'Bonus', aprilStart, { type: TransactionTypeEnum.INCOME, categoryId: salary.id });
            const starbucks = yield* seedStarbucksRefund;
            yield* testDb
                .update(TransactionEntryEntityTable)
                .set({ categoryId: food.id })
                .where(eq(TransactionEntryEntityTable.transactionId, starbucks.expense.id));

            const filters: TransactionFilterInterface = {
                ...DEFAULT_TRANSACTION_FILTER,
                date: { from: januaryStart, to: juneEnd }
            };

            const [legacyExpense, targetedExpense, legacyIncome, targetedIncome] = yield* Effect.all([
                loadLegacyDrillDown(StatisticsDrillDownKindEnum.CATEGORY, food.id, TransactionTypeEnum.EXPENSE, filters, euro.id),
                loadTargetedDrillDown(StatisticsDrillDownKindEnum.CATEGORY, food.id, TransactionTypeEnum.EXPENSE, filters, euro.id),
                loadLegacyDrillDown(StatisticsDrillDownKindEnum.CATEGORY, salary.id, TransactionTypeEnum.INCOME, filters, euro.id),
                loadTargetedDrillDown(StatisticsDrillDownKindEnum.CATEGORY, salary.id, TransactionTypeEnum.INCOME, filters, euro.id)
            ]);

            expect(targetedExpense).toEqual(legacyExpense);
            expect(targetedIncome).toEqual(legacyIncome);
            expect(targetedExpense.trend.slice(0, 5).map(point => point.amount)).toEqual([
                convertToMicroUnits(15),
                0,
                convertToMicroUnits(8),
                convertToMicroUnits(25),
                0
            ]);
            expect(targetedExpense.trend[5]?.amount).toBeGreaterThan(0);
            expect(targetedExpense.trend.reduce((sum, point) => sum + point.amount, 0)).toBe(targetedExpense.summary.amount);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('matches legacy per-month tag breakdown including multi-tag expenses, tagged transfer fees, and income', () =>
        Effect.gen(function* () {
            const card = yield* seed.account({ title: 'Card' });
            const savings = yield* seed.account({ title: 'Savings' });
            const trip = yield* seed.tag('Trip');
            const work = yield* seed.tag('Work');
            const februaryMid = new Date(TREND_MONTHS[1].getFullYear(), TREND_MONTHS[1].getMonth(), 15, 12);
            const mayMid = new Date(TREND_MONTHS[4].getFullYear(), TREND_MONTHS[4].getMonth(), 15, 12);
            const juneMid = new Date(TREND_MONTHS[5].getFullYear(), TREND_MONTHS[5].getMonth(), 15, 12);

            const multiTaggedExpense = yield* spend(card.id, 45, 'Flight', februaryMid);
            yield* seed.transactionTag(multiTaggedExpense.id, trip.id);
            yield* seed.transactionTag(multiTaggedExpense.id, work.id);

            const taggedIncome = yield* spend(card.id, 120, 'Reimbursement', mayMid, { type: TransactionTypeEnum.INCOME });
            yield* seed.transactionTag(taggedIncome.id, trip.id);

            const transfer = yield* seed.directTransfer({
                exchangeRate: 1,
                operatedAt: juneMid,
                sourceAccountId: card.id,
                sourceAmount: convertToMicroUnits(200),
                sourceEntryExchangeRate: 1,
                targetAccountId: savings.id,
                targetAmount: convertToMicroUnits(200),
                toIban: null
            });
            yield* seed.transactionTag(transfer.id, trip.id);
            yield* insertOne(TransactionEntryEntityTable, {
                transactionId: transfer.id,
                accountId: card.id,
                type: TransactionEntryTypeEnum.FEE,
                amount: convertToMicroUnits(3),
                categoryId: null,
                mccCategoryId: null,
                externalId: null,
                exchangeRate: 1,
                baseInstrumentId: DEFAULT_INSTRUMENT_ID,
                baseExchangeRate: 1,
                baseAmount: convertToMicroUnits(3),
                toIban: null,
                originalTransactionId: null
            });

            const fullRefundExpense = yield* spend(card.id, 30, 'Refunded hotel', juneMid);
            yield* seed.transactionTag(fullRefundExpense.id, work.id);
            const fullRefundReversal = yield* spend(card.id, -30, 'Hotel reversal', juneMid);
            yield* seed.transactionTag(fullRefundReversal.id, work.id);

            const filters: TransactionFilterInterface = {
                ...DEFAULT_TRANSACTION_FILTER,
                date: { from: startOfMonth(TREND_MONTHS[0]), to: endOfMonth(TREND_MONTHS[5]) }
            };

            const [legacyTripExpense, targetedTripExpense, legacyTripIncome, targetedTripIncome, legacyWorkExpense, targetedWorkExpense] =
                yield* Effect.all([
                    loadLegacyDrillDown(
                        StatisticsDrillDownKindEnum.TAG,
                        trip.id,
                        TransactionTypeEnum.EXPENSE,
                        filters,
                        DEFAULT_INSTRUMENT_ID
                    ),
                    loadTargetedDrillDown(
                        StatisticsDrillDownKindEnum.TAG,
                        trip.id,
                        TransactionTypeEnum.EXPENSE,
                        filters,
                        DEFAULT_INSTRUMENT_ID
                    ),
                    loadLegacyDrillDown(
                        StatisticsDrillDownKindEnum.TAG,
                        trip.id,
                        TransactionTypeEnum.INCOME,
                        filters,
                        DEFAULT_INSTRUMENT_ID
                    ),
                    loadTargetedDrillDown(
                        StatisticsDrillDownKindEnum.TAG,
                        trip.id,
                        TransactionTypeEnum.INCOME,
                        filters,
                        DEFAULT_INSTRUMENT_ID
                    ),
                    loadLegacyDrillDown(
                        StatisticsDrillDownKindEnum.TAG,
                        work.id,
                        TransactionTypeEnum.EXPENSE,
                        filters,
                        DEFAULT_INSTRUMENT_ID
                    ),
                    loadTargetedDrillDown(
                        StatisticsDrillDownKindEnum.TAG,
                        work.id,
                        TransactionTypeEnum.EXPENSE,
                        filters,
                        DEFAULT_INSTRUMENT_ID
                    )
                ]);

            expect(targetedTripExpense).toEqual(legacyTripExpense);
            expect(targetedTripIncome).toEqual(legacyTripIncome);
            expect(targetedWorkExpense).toEqual(legacyWorkExpense);
            expect(targetedTripExpense.summary).toEqual({ amount: convertToMicroUnits(48), transactionCount: 2 });
        }).pipe(Effect.provide(TestLayer))
    );
});
