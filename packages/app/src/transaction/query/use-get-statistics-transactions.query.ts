import { StatisticsRepository, TransactionTypeEnum } from '@budgie/contracts';
import * as Option from 'effect/Option';

import { isDefined } from '@rnw-community/shared';

import { TRANSACTION_LIST_TABLES } from '../constant/transaction-list-tables.constant';
import { buildTransactionFilterKey } from '../utils/build-transaction-filter-key.util';
import { transactionFilterQueryFamily } from '../utils/transaction-filter-query-family.util';

import { useGetTransactionSectionsQuery } from './use-get-transaction-sections.query';

import type { LanguageEnum, StatisticsFilterInterface, TransactionFilterInterface } from '@budgie/contracts';

const buildTransactionFilter = (filters: StatisticsFilterInterface): TransactionFilterInterface => ({
    accountIds: filters.accountIds,
    categoryIds: filters.categoryIds,
    date: filters.date,
    amount: filters.amount,
    tagIds: filters.tagIds,
    types: isDefined(filters.type) ? [filters.type] : null
});

const statisticsTransactionsFamily = transactionFilterQueryFamily(
    TRANSACTION_LIST_TABLES,
    StatisticsRepository,
    (
        statisticsRepository,
        baseFilters,
        [type, excludedCategoryIds, language, limit]: readonly [
            TransactionTypeEnum.INCOME | TransactionTypeEnum.EXPENSE | null,
            readonly number[] | null,
            LanguageEnum,
            number
        ]
    ) =>
        statisticsRepository.getTransactions(
            {
                type,
                date: baseFilters.date,
                categoryIds: baseFilters.categoryIds,
                excludedCategoryIds: isDefined(excludedCategoryIds) ? [...excludedCategoryIds] : null,
                tagIds: baseFilters.tagIds,
                accountIds: baseFilters.accountIds,
                amount: baseFilters.amount
            },
            limit,
            language
        )
);

export const statisticsTransactionsAtom = ([filters, language, limit]: readonly [StatisticsFilterInterface, LanguageEnum, number]) =>
    statisticsTransactionsFamily(buildTransactionFilter(filters), [filters.type, filters.excludedCategoryIds, language, limit]);

export const useGetStatisticsTransactionsQuery = (filters: StatisticsFilterInterface) => {
    const excludedCategoryKey = filters.excludedCategoryIds?.join(',') ?? 'null';
    const filterKey = `${buildTransactionFilterKey(buildTransactionFilter(filters))}|${excludedCategoryKey}`;

    return useGetTransactionSectionsQuery(
        (limit, language) => statisticsTransactionsAtom([filters, language, limit]),
        filterKey,
        Option.none()
    );
};
