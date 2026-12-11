import {
    AccountEntityTable,
    InstrumentEntityTable,
    TransactionEntityTable,
    TransactionEntryEntityTable,
    TransactionTypeEnum,
    TransactionViewRepository
} from '@budgie/contracts';
import { getTransactionCategoryEntries } from '@budgie/ledger';
import { format } from 'date-fns/format';
import { startOfMonth } from 'date-fns/startOfMonth';
import { subMonths } from 'date-fns/subMonths';
import * as Effect from 'effect/Effect';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import * as Atom from 'effect/reactivity/Atom';

import { isDefined, isPositiveNumber } from '@rnw-community/shared';

import { useLiveAtomValue } from '../../@generic/hook/use-live-atom-value.hook';
import { databaseQueryAtom } from '../../@generic/utils/database-query-atom.util';

import type { SimilarTransactionStatsKeyInterface } from '../interface/similar-transaction-stats-key.interface';
import type {
    SimilarTransactionMonthRowInterface,
    SimilarTransactionStatsInterface,
    SimilarTransactionStatsQueryInterface,
    TransactionWithRelationsEntityInterface
} from '@budgie/contracts';

const SIMILAR_STATS_MONTHS = 6;

const getPrimaryAccountId = (transaction: TransactionWithRelationsEntityInterface): number | null => {
    if (transaction.type === TransactionTypeEnum.EXPENSE) {
        return transaction.fromAccountId;
    }

    if (transaction.type === TransactionTypeEnum.INCOME) {
        return transaction.toAccountId;
    }

    return null;
};

const buildSimilarStatsQuery = (transaction: TransactionWithRelationsEntityInterface): SimilarTransactionStatsQueryInterface | null => {
    const accountId = getPrimaryAccountId(transaction);
    const categoryId = getTransactionCategoryEntries(transaction.entries).at(0)?.categoryId ?? null;
    const canFetch =
        isPositiveNumber(accountId) &&
        (transaction.type === TransactionTypeEnum.EXPENSE || transaction.type === TransactionTypeEnum.INCOME);

    if (!canFetch) {
        return null;
    }

    return {
        transactionId: transaction.id,
        type: transaction.type,
        operatedAt: transaction.operatedAt,
        title: transaction.title,
        comment: transaction.comment,
        accountId,
        categoryId,
        months: SIMILAR_STATS_MONTHS
    };
};

const buildSimilarMonthKeys = (operatedAt: Date): string[] =>
    Array.from({ length: SIMILAR_STATS_MONTHS }, (_, index) =>
        format(startOfMonth(subMonths(operatedAt, SIMILAR_STATS_MONTHS - 1 - index)), 'yyyy-MM')
    );

const buildEmptyMonth = (monthKey: string, currencySymbol: string): SimilarTransactionMonthRowInterface => ({
    monthKey,
    totalAmount: 0,
    count: 0,
    currencySymbol
});

const fillSimilarStatsMonths = (stats: SimilarTransactionStatsInterface, operatedAt: Date): SimilarTransactionStatsInterface => {
    const monthMap = new Map(stats.months.map(month => [month.monthKey, month]));
    const months = buildSimilarMonthKeys(operatedAt).map(
        monthKey => monthMap.get(monthKey) ?? buildEmptyMonth(monthKey, stats.currencySymbol)
    );

    return { ...stats, months };
};

const toSimilarStatsKey = (query: SimilarTransactionStatsQueryInterface | null): SimilarTransactionStatsKeyInterface | null => {
    if (!isDefined(query)) {
        return null;
    }

    const { operatedAt, ...rest } = query;

    return { ...rest, operatedAtMs: operatedAt.getTime() };
};

const similarStatsFamily = Atom.family((query: SimilarTransactionStatsKeyInterface | null) =>
    databaseQueryAtom(
        [TransactionEntityTable, TransactionEntryEntityTable, AccountEntityTable, InstrumentEntityTable],
        isDefined(query)
            ? Effect.flatMap(TransactionViewRepository, transactionViewRepository => {
                  const { operatedAtMs, ...rest } = query;
                  const operatedAt = new Date(operatedAtMs);

                  return transactionViewRepository
                      .findSimilarStats({ ...rest, operatedAt })
                      .pipe(Effect.map(result => (isDefined(result) ? fillSimilarStatsMonths(result, operatedAt) : null)));
              })
            : Effect.succeed(null)
    )
);

export const similarStatsAtom = (query: SimilarTransactionStatsQueryInterface | null) => similarStatsFamily(toSimilarStatsKey(query));

export const useTransactionInfoSimilarStatsQuery = (transaction: TransactionWithRelationsEntityInterface) => {
    const result = useLiveAtomValue(similarStatsAtom(buildSimilarStatsQuery(transaction)));

    return { stats: AsyncResult.isSuccess(result) ? result.value : null, isLoading: result.waiting };
};
