import { TransactionFilterInterface, TransactionViewRepository } from '@budgie/contracts';
import * as AsyncResult from 'effect/reactivity/AsyncResult';

import { useLiveAtomValue } from '../../@generic/hook/use-live-atom-value.hook';
import { TRANSACTION_FILTER_TABLES } from '../constant/transaction-filter-tables.constant';
import { transactionFilterQueryFamily } from '../utils/transaction-filter-query-family.util';

const transactionCountFamily = transactionFilterQueryFamily(
    TRANSACTION_FILTER_TABLES,
    TransactionViewRepository,
    (transactionViewRepository, filters) => transactionViewRepository.countAll(filters)
);

export const transactionCountAtom = (filters: TransactionFilterInterface) => transactionCountFamily(filters, null);

export const useGetTransactionCountQuery = (filters: TransactionFilterInterface) => {
    const result = useLiveAtomValue(transactionCountAtom(filters));

    return {
        count: AsyncResult.getOrElse(result, () => []).at(0)?.value ?? 0,
        isLoading: AsyncResult.isInitial(result)
    };
};
