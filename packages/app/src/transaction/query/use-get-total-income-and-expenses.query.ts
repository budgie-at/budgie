import { DateRangeInterface, StatisticsRepository, TransactionFilterInterface, convertFromMicroUnits } from '@budgie/contracts';
import { useAtomValue } from '@effect/atom-react/Hooks';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import * as Atom from 'effect/reactivity/Atom';

import { isDefined } from '@rnw-community/shared';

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

export const periodComparisonIncomeAndExpensesAtom = transactionFilterQueryFamily(
    STATISTICS_TABLES,
    StatisticsRepository,
    (statisticsRepository, filters, [defaultInstrumentId, previousFromMs, previousToMs]: readonly [number, number | null, number | null]) =>
        statisticsRepository.getPeriodComparisonIncomeAndExpenseQuery(
            filters,
            isDefined(previousFromMs) && isDefined(previousToMs) ? { from: new Date(previousFromMs), to: new Date(previousToMs) } : null,
            defaultInstrumentId
        )
);

export const useGetPeriodComparisonIncomeAndExpensesQuery = (
    filters: TransactionFilterInterface,
    previousRange: DateRangeInterface | null
) => {
    const defaultInstrumentId = useAtomValue(defaultInstrumentIdAtom);
    const result = useLiveAtomValue(
        periodComparisonIncomeAndExpensesAtom(filters, [
            defaultInstrumentId,
            previousRange?.from?.getTime() ?? null,
            previousRange?.to?.getTime() ?? null
        ])
    );
    const { currentIncome, currentExpense, previousIncome, previousExpense } = AsyncResult.getOrElse(result, () => []).at(0) ?? {
        currentIncome: 0,
        currentExpense: 0,
        previousIncome: 0,
        previousExpense: 0
    };

    return {
        income: convertFromMicroUnits(currentIncome),
        expense: convertFromMicroUnits(currentExpense),
        previousIncome: convertFromMicroUnits(previousIncome),
        previousExpense: convertFromMicroUnits(previousExpense),
        isLoading: AsyncResult.isInitial(result)
    };
};
