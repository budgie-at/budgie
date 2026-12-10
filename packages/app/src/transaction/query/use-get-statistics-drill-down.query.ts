import { StatisticsDrillDownKindEnum, StatisticsRepository, TransactionTypeEnum } from '@budgie/contracts';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { endOfMonth } from 'date-fns/endOfMonth';
import { fromUnixTime } from 'date-fns/fromUnixTime';
import { isBefore } from 'date-fns/isBefore';
import { startOfMonth } from 'date-fns/startOfMonth';
import { subMonths } from 'date-fns/subMonths';
import * as Effect from 'effect/Effect';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import { useState } from 'react';

import { isDefined } from '@rnw-community/shared';

import { useLiveAtomValue } from '../../@generic/hook/use-live-atom-value.hook';
import { CategorizeInboxKindEnum } from '../../categorize-inbox/enum/categorize-inbox-kind.enum';
import { defaultInstrumentIdAtom } from '../../settings/constants/settings-atoms.constant';
import { STATISTICS_TABLES } from '../constant/statistics-tables.constant';
import { transactionFilterQueryFamily } from '../utils/transaction-filter-query-family.util';

import type { StatisticsDrillDownKeyInterface } from '../interface/statistics-drill-down-key.interface';
import type { StatisticsDrillDownSummaryInterface } from '../interface/statistics-drill-down-summary.interface';
import type { TransactionFilterInterface } from '@budgie/contracts';

const TREND_MONTH_COUNT = 6;

const buildTrendMonths = (referenceMonth: Date): readonly Date[] =>
    Array.from({ length: TREND_MONTH_COUNT }, (_, index) => subMonths(referenceMonth, TREND_MONTH_COUNT - 1 - index));

const statisticsDrillDownAtom = transactionFilterQueryFamily(
    STATISTICS_TABLES,
    StatisticsRepository,
    (statisticsRepository, filters, key: StatisticsDrillDownKeyInterface) => {
        const trendMonths = buildTrendMonths(new Date(key.referenceMonthMs));
        const isIncome = key.type === TransactionTypeEnum.INCOME;
        const isCategory = key.kind === CategorizeInboxKindEnum.CATEGORY;
        const drillDownKind = isCategory ? StatisticsDrillDownKindEnum.CATEGORY : StatisticsDrillDownKindEnum.TAG;
        const refundFilters: TransactionFilterInterface = isCategory
            ? { ...filters, categoryIds: [key.entityId] }
            : { ...filters, tagIds: [key.entityId] };
        const summaryQuery = {
            kind: drillDownKind,
            entityId: key.entityId,
            type: key.type,
            filters,
            defaultInstrumentId: key.defaultInstrumentId
        };
        const trendBuckets = trendMonths.map(month => ({ from: startOfMonth(month), to: endOfMonth(month) }));

        return Effect.all(
            {
                entityRows: statisticsRepository.getDrillDownSummaryQuery(summaryQuery),
                totals: statisticsRepository.getTotalIncomeAndExpenseQuery(filters, key.defaultInstrumentId),
                refunds: isIncome ? Effect.succeed([]) : statisticsRepository.getNettedRefundsQuery(refundFilters, key.defaultInstrumentId),
                trendRows: statisticsRepository.getDrillDownTrendQuery({ ...summaryQuery, buckets: trendBuckets })
            },
            { concurrency: 'unbounded' }
        ).pipe(
            Effect.map(({ entityRows, totals, trendRows, refunds }) => {
                const entity = entityRows.at(0) ?? { amount: 0, transactionCount: 0 };
                const amountByBucket = new Map(trendRows.map(row => [row.bucket, row.amount]));
                const trend = trendMonths.map((month, index) => ({ month, amount: amountByBucket.get(index) ?? 0 }));
                const total = totals.at(0);
                const base = isIncome ? (total?.income ?? 0) : (total?.expense ?? 0);
                const refund = refunds.at(0);
                const purchasedAt = refund?.purchasedAt ?? null;

                return {
                    amount: entity.amount,
                    transactionCount: entity.transactionCount,
                    base,
                    trend,
                    nettedRefund: isDefined(purchasedAt)
                        ? {
                              amount: refund?.amount ?? 0,
                              purchasedAt: fromUnixTime(purchasedAt),
                              isPurchaseInPeriod: !isBefore(fromUnixTime(purchasedAt), filters.date?.from ?? 0)
                          }
                        : null
                };
            })
        );
    }
);

export const useGetStatisticsDrillDownQuery = (
    kind: CategorizeInboxKindEnum,
    entityId: number,
    type: TransactionTypeEnum.INCOME | TransactionTypeEnum.EXPENSE,
    filters: TransactionFilterInterface
) => {
    const defaultInstrumentId = useAtomValue(defaultInstrumentIdAtom);
    const [now] = useState(() => new Date());
    const referenceMonth = startOfMonth(filters.date?.to ?? now);
    const result = useLiveAtomValue(
        statisticsDrillDownAtom(filters, {
            kind,
            entityId,
            type,
            referenceMonthMs: referenceMonth.getTime(),
            defaultInstrumentId
        })
    );

    return {
        summary: AsyncResult.getOrElse(result, (): StatisticsDrillDownSummaryInterface => ({
            amount: 0,
            transactionCount: 0,
            base: 0,
            trend: buildTrendMonths(referenceMonth).map(month => ({ month, amount: 0 })),
            nettedRefund: null
        })),
        referenceMonth,
        isLoading: AsyncResult.isInitial(result)
    };
};
