import { TransactionViewRepository } from '@budgie/contracts';
import * as Option from 'effect/Option';

import { TRANSACTION_LIST_TABLES } from '../constant/transaction-list-tables.constant';
import { buildTransactionFilterKey } from '../utils/build-transaction-filter-key.util';
import { transactionFilterQueryFamily } from '../utils/transaction-filter-query-family.util';

import { useGetTransactionSectionsQuery } from './use-get-transaction-sections.query';

import type { LanguageEnum, TransactionFilterInterface } from '@budgie/contracts';

export const uncategorizedTransactionsAtom = transactionFilterQueryFamily(
    TRANSACTION_LIST_TABLES,
    TransactionViewRepository,
    (transactionViewRepository, filters, [language, limit]: readonly [LanguageEnum, number]) =>
        transactionViewRepository.getUncategorized(limit, filters, language)
);

export const useGetUncategorizedTransactionsQuery = (filters: TransactionFilterInterface) =>
    useGetTransactionSectionsQuery(
        (limit, language) => uncategorizedTransactionsAtom(filters, [language, limit]),
        buildTransactionFilterKey(filters),
        Option.none()
    );
