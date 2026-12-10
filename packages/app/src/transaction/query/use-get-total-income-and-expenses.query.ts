import { StatisticsRepository, TransactionFilterInterface, convertFromMicroUnits } from '@budgie/contracts';
import { useAtomValue } from '@effect/atom-react/Hooks';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import * as Atom from 'effect/reactivity/Atom';

import { useLiveAtomValue } from '../../@generic/hook/use-live-atom-value.hook';
import { defaultInstrumentIdAtom } from '../../settings/constants/settings-atoms.constant';
import { STATISTICS_TABLES } from '../constant/statistics-tables.constant';
import { transactionFilterQueryFamily } from '../utils/transaction-filter-query-family.util';

const emptyTotalIncomeAndExpensesAtom = Atom.make(AsyncResult.success<never[]>([]));

export const totalIncomeAndExpensesAtom = transactionFilterQueryFamily(
    STATISTICS_TABLES,
    StatisticsRepository,
    (statisticsRepository, filters, defaultInstrumentId: number) =>
        statisticsRepository.getTotalIncomeAndExpenseQuery(filters, defaultInstrumentId)
);

export const useGetTotalIncomeAndExpensesQuery = (filters: TransactionFilterInterface, isEnabled = true) => {
    const defaultInstrumentId = useAtomValue(defaultInstrumentIdAtom);
    const result = useLiveAtomValue(isEnabled ? totalIncomeAndExpensesAtom(filters, defaultInstrumentId) : emptyTotalIncomeAndExpensesAtom);
    const { income, expense } = AsyncResult.getOrElse(result, () => []).at(0) ?? { income: 0, expense: 0 };

    return {
        income: convertFromMicroUnits(income),
        expense: convertFromMicroUnits(expense),
        isLoading: isEnabled && AsyncResult.isInitial(result)
    };
};
