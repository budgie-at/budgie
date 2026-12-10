import { CategoryEntityTable, DefaultCategoryTranslationEntityTable, StatisticsRepository } from '@budgie/contracts';
import { useAtomValue } from '@effect/atom-react/Hooks';
import * as Effect from 'effect/Effect';
import * as AsyncResult from 'effect/reactivity/AsyncResult';

import { useLiveAtomValue } from '../../@generic/hook/use-live-atom-value.hook';
import { defaultInstrumentIdAtom } from '../../settings/constants/settings-atoms.constant';
import { useSetting } from '../../settings/hook/use-setting.hook';
import { STATISTICS_TABLES } from '../constant/statistics-tables.constant';
import { transactionFilterQueryFamily } from '../utils/transaction-filter-query-family.util';

import type { LanguageEnum, TransactionFilterInterface } from '@budgie/contracts';

export const statisticsByCategoryAtom = transactionFilterQueryFamily(
    [...STATISTICS_TABLES, CategoryEntityTable, DefaultCategoryTranslationEntityTable],
    StatisticsRepository,
    (statisticsRepository, filters, [defaultInstrumentId, language]: readonly [number, LanguageEnum]) =>
        Effect.all(
            {
                incomeByCategory: statisticsRepository.getIncomeByCategoryQuery(filters, defaultInstrumentId, language),
                expenseByCategory: statisticsRepository.getExpenseByCategoryQuery(filters, defaultInstrumentId, language)
            },
            { concurrency: 'unbounded' }
        )
);

export const useGetStatisticsByCategoryQuery = (filters: TransactionFilterInterface) => {
    const language = useSetting('language');
    const defaultInstrumentId = useAtomValue(defaultInstrumentIdAtom);
    const result = useLiveAtomValue(statisticsByCategoryAtom(filters, [defaultInstrumentId, language]));

    return {
        ...AsyncResult.getOrElse(result, () => ({ incomeByCategory: [], expenseByCategory: [] })),
        isLoading: AsyncResult.isInitial(result)
    };
};
