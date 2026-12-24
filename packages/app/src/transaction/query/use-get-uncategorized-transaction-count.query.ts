import { TransactionFilterInterface, TransactionViewRepository } from '@budgie/contracts';
import * as AsyncResult from 'effect/reactivity/AsyncResult';

import { useLiveAtomValue } from '../../@generic/hook/use-live-atom-value.hook';
import { TRANSACTION_FILTER_TABLES } from '../constant/transaction-filter-tables.constant';
import { transactionFilterQueryFamily } from '../utils/transaction-filter-query-family.util';

const uncategorizedTransactionCountFamily = transactionFilterQueryFamily(
    TRANSACTION_FILTER_TABLES,
    TransactionViewRepository,
    (transactionViewRepository, filters) => transactionViewRepository.countUncategorized(filters)
);

export const uncategorizedTransactionCountAtom = (filters: TransactionFilterInterface) =>
    uncategorizedTransactionCountFamily(filters, null);

export const useGetUncategorizedTransactionCountQuery = (filters: TransactionFilterInterface) => {
    const result = useLiveAtomValue(uncategorizedTransactionCountAtom(filters));
    const row = AsyncResult.getOrElse(result, () => []).at(0);
    const income = row?.income ?? 0;
    const expense = row?.expense ?? 0;

    return {
        count: income + expense,
        isLoading: AsyncResult.isInitial(result)
    };
};
