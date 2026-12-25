import { vi } from 'bun:test';

import { DEFAULT_TRANSACTION_FILTER, LanguageEnum, TransactionTypeEnum } from '@budgie/contracts';
import { beforeEach, describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { readTestAtom } from './fixture/create-test-atom-runtime';

vi.mock('@effect/atom-react/Hooks', () => ({ useAtomValue: readTestAtom }));
vi.mock('../src/@generic/hook/use-live-atom-value.hook', () => ({ useLiveAtomValue: readTestAtom }));

const queryStats = vi.hoisted(() => {
    const netWorthFromDays: (string | null)[] = [];
    const seenFilters: { readonly categoryIds: number[] | null; readonly dateFromMs: number | null; readonly dateToMs: number | null }[] =
        [];

    return {
        totalsCalls: 0,
        drillDownSummaryCalls: 0,
        drillDownTrendCalls: 0,
        nettedRefundCalls: 0,
        statisticsTransactionsCalls: 0,
        netWorthCalls: 0,
        netWorthFromDays,
        seenFilters
    };
});

vi.mock('react', () => ({
    createContext: vi.fn(),
    useState: (initial: () => Date) => [initial(), vi.fn()]
}));

vi.mock('../src/@generic/hook/use-today.hook', () => ({
    useToday: () => new Date(Date.UTC(2026, 5, 15))
}));

vi.mock('../src/@generic/runtime/app.runtime', async () => {
    const [{ createTestAtomRuntime }, Market] = await Promise.all([import('./fixture/create-test-atom-runtime'), import('@budgie/market')]);

    return createTestAtomRuntime(({ Contracts, Effect: EffectModule, Layer: LayerModule }) =>
        LayerModule.mergeAll(
            LayerModule.mock(Contracts.StatisticsRepository)({
                getTotalIncomeAndExpenseQuery: filters =>
                    EffectModule.sync(() => {
                        queryStats.totalsCalls += 1;
                        queryStats.seenFilters.push({
                            categoryIds: filters.categoryIds,
                            dateFromMs: filters.date?.from?.getTime() ?? null,
                            dateToMs: filters.date?.to?.getTime() ?? null
                        });

                        return [{ income: 250_000_000, expense: 120_000_000 }];
                    }),
                getDrillDownSummaryQuery: () =>
                    EffectModule.sync(() => {
                        queryStats.drillDownSummaryCalls += 1;

                        return [{ amount: 80_000_000, transactionCount: 4 }];
                    }),
                getDrillDownTrendQuery: () =>
                    EffectModule.sync(() => {
                        queryStats.drillDownTrendCalls += 1;

                        return [{ bucket: 5, amount: 80_000_000, transactionCount: 4 }];
                    }),
                getNettedRefundsQuery: () =>
                    EffectModule.sync(() => {
                        queryStats.nettedRefundCalls += 1;

                        return [];
                    }),
                getTransactions: () =>
                    EffectModule.sync(() => {
                        queryStats.statisticsTransactionsCalls += 1;

                        return [];
                    })
            }),
            LayerModule.mock(Market.WealthSeriesService)({
                loadNetWorth: (_baseInstrumentId: number, fromDay: string | null) =>
                    EffectModule.sync(() => {
                        queryStats.netWorthCalls += 1;
                        queryStats.netWorthFromDays.push(fromDay);

                        return [
                            { day: '2025-01-10', value: 100, assets: 100, liabilities: 0, isEstimated: false },
                            { day: '2025-06-20', value: 150, assets: 150, liabilities: 0, isEstimated: false },
                            { day: '2026-01-05', value: 200, assets: 200, liabilities: 0, isEstimated: false },
                            { day: '2026-03-20', value: 250, assets: 250, liabilities: 0, isEstimated: false },
                            { day: '2026-05-20', value: 300, assets: 300, liabilities: 0, isEstimated: false },
                            { day: '2026-06-15', value: 350, assets: 350, liabilities: 0, isEstimated: false }
                        ];
                    })
            })
        )
    );
});

import { CategorizeInboxKindEnum } from '../src/categorize-inbox/enum/categorize-inbox-kind.enum';
import { useGetStatisticsDrillDownQuery } from '../src/transaction/query/use-get-statistics-drill-down.query';
import { statisticsTransactionsAtom } from '../src/transaction/query/use-get-statistics-transactions.query';
import {
    totalIncomeAndExpensesAtom,
    useGetTotalIncomeAndExpensesQuery
} from '../src/transaction/query/use-get-total-income-and-expenses.query';
import { WealthHistoryStatusEnum } from '../src/wealth/enum/wealth-history-status.enum';
import { WealthRangeEnum } from '../src/wealth/enum/wealth-range.enum';
import { useNetWorthSeriesQuery } from '../src/wealth/query/use-net-worth-series.query';

const buildFilter = (fromMs: number, toMs: number) => ({
    ...DEFAULT_TRANSACTION_FILTER,
    date: { from: new Date(fromMs), to: new Date(toMs) }
});

const buildStatisticsFilter = (fromMs: number, toMs: number) => ({
    type: TransactionTypeEnum.EXPENSE as const,
    date: { from: new Date(fromMs), to: new Date(toMs) },
    categoryIds: null,
    excludedCategoryIds: null,
    tagIds: null,
    accountIds: null,
    amount: null
});

describe('analytics date-key normalization and wealth range slicing', () => {
    beforeEach(() => {
        queryStats.totalsCalls = 0;
        queryStats.drillDownSummaryCalls = 0;
        queryStats.drillDownTrendCalls = 0;
        queryStats.nettedRefundCalls = 0;
        queryStats.statisticsTransactionsCalls = 0;
        queryStats.netWorthCalls = 0;
        queryStats.netWorthFromDays.length = 0;
        queryStats.seenFilters.length = 0;
    });

    it.effect('reuses totalIncomeAndExpensesAtom across fresh Date instances and skips query when disabled', () =>
        Effect.sync(() => {
            const disabled = useGetTotalIncomeAndExpensesQuery(DEFAULT_TRANSACTION_FILTER, false);

            expect(disabled).toEqual({ income: 0, expense: 0, isLoading: false });
            expect(queryStats.totalsCalls).toBe(0);

            const fromMs = Date.UTC(2026, 3, 1);
            const toMs = Date.UTC(2026, 3, 30);
            const first = useGetTotalIncomeAndExpensesQuery({ ...buildFilter(fromMs, toMs), categoryIds: [] });
            const second = useGetTotalIncomeAndExpensesQuery({ ...buildFilter(fromMs, toMs), categoryIds: [] });

            expect(first).toEqual({ income: 250, expense: 120, isLoading: false });
            expect(second).toEqual({ income: 250, expense: 120, isLoading: false });
            expect(queryStats.totalsCalls).toBe(1);
            expect(queryStats.seenFilters).toEqual([{ categoryIds: [], dateFromMs: fromMs, dateToMs: toMs }]);
            expect(totalIncomeAndExpensesAtom({ ...DEFAULT_TRANSACTION_FILTER, date: { from: null, to: null } }, 1)).toBe(
                totalIncomeAndExpensesAtom(DEFAULT_TRANSACTION_FILTER, 1)
            );
        })
    );

    it.effect('reuses statisticsDrillDownAtom and statisticsTransactionsAtom across fresh Date instances', () =>
        Effect.sync(() => {
            const fromMs = Date.UTC(2026, 4, 1);
            const toMs = Date.UTC(2026, 4, 31);
            const firstDrillDown = useGetStatisticsDrillDownQuery(
                CategorizeInboxKindEnum.CATEGORY,
                7,
                TransactionTypeEnum.EXPENSE,
                buildFilter(fromMs, toMs)
            );
            const secondDrillDown = useGetStatisticsDrillDownQuery(
                CategorizeInboxKindEnum.CATEGORY,
                7,
                TransactionTypeEnum.EXPENSE,
                buildFilter(fromMs, toMs)
            );

            expect(firstDrillDown.summary.amount).toBe(80_000_000);
            expect(secondDrillDown.summary.amount).toBe(80_000_000);
            expect(queryStats.drillDownSummaryCalls).toBe(1);
            expect(queryStats.drillDownTrendCalls).toBe(1);
            expect(queryStats.nettedRefundCalls).toBe(1);
            expect(queryStats.totalsCalls).toBe(1);

            const firstAtom = statisticsTransactionsAtom([buildStatisticsFilter(fromMs, toMs), LanguageEnum.EN, 21]);
            const secondAtom = statisticsTransactionsAtom([buildStatisticsFilter(fromMs, toMs), LanguageEnum.EN, 21]);

            expect(firstAtom).toBe(secondAtom);
            readTestAtom(firstAtom);
            readTestAtom(secondAtom);
            expect(queryStats.statisticsTransactionsCalls).toBe(1);
        })
    );

    it.effect('loads full net worth history once and slices ranges synchronously in memory', () =>
        Effect.sync(() => {
            const month = useNetWorthSeriesQuery(WealthRangeEnum.MONTH);
            const threeMonths = useNetWorthSeriesQuery(WealthRangeEnum.THREE_MONTHS);
            const yearToDate = useNetWorthSeriesQuery(WealthRangeEnum.YEAR_TO_DATE);
            const year = useNetWorthSeriesQuery(WealthRangeEnum.YEAR);
            const all = useNetWorthSeriesQuery(WealthRangeEnum.ALL);

            expect(queryStats.netWorthCalls).toBe(1);
            expect(queryStats.netWorthFromDays).toEqual([null]);
            expect(month.points.map(point => point.day)).toEqual(['2026-05-20', '2026-06-15']);
            expect(month.shownRange).toBe(WealthRangeEnum.MONTH);
            expect(month.shownStartDay).toBe('2026-05-15');
            expect(month.historyStatus).toBe(WealthHistoryStatusEnum.AVAILABLE);
            expect(threeMonths.points.map(point => point.day)).toEqual(['2026-03-20', '2026-05-20', '2026-06-15']);
            expect(yearToDate.points.map(point => point.day)).toEqual(['2026-01-05', '2026-03-20', '2026-05-20', '2026-06-15']);
            expect(year.points.map(point => point.day)).toEqual(['2025-06-20', '2026-01-05', '2026-03-20', '2026-05-20', '2026-06-15']);
            expect(all.points.map(point => point.day)).toEqual([
                '2025-01-10',
                '2025-06-20',
                '2026-01-05',
                '2026-03-20',
                '2026-05-20',
                '2026-06-15'
            ]);
            expect(all.latestPoint.value).toBe(350);
        })
    );
});
