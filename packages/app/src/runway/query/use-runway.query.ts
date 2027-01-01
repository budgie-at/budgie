import {
    CategoryEntityTable,
    DEFAULT_TRANSACTION_FILTER,
    DefaultCategoryTranslationEntityTable,
    RUNWAY_WINDOW_MONTHS,
    RunwayDriverDimensionEnum,
    StatisticsRepository,
    TagEntityTable
} from '@budgie/contracts';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { startOfMonth } from 'date-fns/startOfMonth';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import * as Atom from 'effect/reactivity/Atom';

import { useLiveAtomValue } from '../../@generic/hook/use-live-atom-value.hook';
import { useToday } from '../../@generic/hook/use-today.hook';
import { bootAtomRuntime } from '../../@generic/runtime/app.runtime';
import { databaseQueryFamily } from '../../@generic/utils/database-query-family.util';
import { defaultInstrumentIdAtom } from '../../settings/constants/settings-atoms.constant';
import { useSetting } from '../../settings/hook/use-setting.hook';
import { STATISTICS_TABLES } from '../../transaction/constant/statistics-tables.constant';
import { aggregateRunwayDrivers } from '../utils/aggregate-runway-drivers.util';
import { computeRunway } from '../utils/compute-runway.util';
import { fillRunwaySeriesMonths } from '../utils/fill-runway-series-months.util';

import type { RunwayComputationInterface } from '../interface/runway-computation.interface';
import type { UseRunwayQueryParams } from '../interface/use-runway-query-params.interface';
import type { LanguageEnum, RunwayDriverSeriesRowInterface, RunwaySeriesRowInterface } from '@budgie/contracts';

const emptyRunwaySeriesAtom = Atom.make(AsyncResult.success<RunwaySeriesRowInterface[]>([]));
const idleRunwayDriverSeriesAtom = Atom.make(AsyncResult.initial<RunwayDriverSeriesRowInterface[]>());

export const runwaySeriesAtom = databaseQueryFamily(
    STATISTICS_TABLES,
    StatisticsRepository,
    (
        statisticsRepository,
        [defaultInstrumentId, isCryptoIncluded]: readonly [instrumentId: number, isCryptoIncluded: boolean, monthStart: number]
    ) => statisticsRepository.getRunwaySeriesQuery(DEFAULT_TRANSACTION_FILTER, defaultInstrumentId, RUNWAY_WINDOW_MONTHS, isCryptoIncluded),
    bootAtomRuntime
);

export const runwayDriverSeriesAtom = databaseQueryFamily(
    [...STATISTICS_TABLES, CategoryEntityTable, DefaultCategoryTranslationEntityTable, TagEntityTable],
    StatisticsRepository,
    (
        statisticsRepository,
        [defaultInstrumentId, dimension, language, isCryptoIncluded]: readonly [
            instrumentId: number,
            dimension: RunwayDriverDimensionEnum,
            language: LanguageEnum,
            isCryptoIncluded: boolean,
            monthStart: number
        ]
    ) =>
        statisticsRepository.getRunwayDriverSeriesQuery(
            DEFAULT_TRANSACTION_FILTER,
            defaultInstrumentId,
            dimension,
            RUNWAY_WINDOW_MONTHS,
            language,
            isCryptoIncluded
        )
);

export const useRunwayQuery = (params: UseRunwayQueryParams) => {
    const { dimension, liquid, isAllIn } = params;
    const language = useSetting('language');
    const isCryptoIncluded = useSetting('isRunwayCryptoIncluded');
    const defaultInstrumentId = useAtomValue(defaultInstrumentIdAtom);
    const today = useToday();
    const monthStart = startOfMonth(today).getTime();
    const needsCategoryDrivers = !isAllIn && dimension !== RunwayDriverDimensionEnum.CATEGORY;
    const seriesResult = useLiveAtomValue(runwaySeriesAtom([defaultInstrumentId, isCryptoIncluded, monthStart]));
    const driverResult = useLiveAtomValue(runwayDriverSeriesAtom([defaultInstrumentId, dimension, language, isCryptoIncluded, monthStart]));
    const categoryDriverResult = useLiveAtomValue(
        !isAllIn || dimension === RunwayDriverDimensionEnum.CATEGORY
            ? runwayDriverSeriesAtom([defaultInstrumentId, RunwayDriverDimensionEnum.CATEGORY, language, isCryptoIncluded, monthStart])
            : idleRunwayDriverSeriesAtom
    );
    const seriesRows = fillRunwaySeriesMonths(
        AsyncResult.getOrElse(seriesResult, () => []),
        today
    );
    const breakdown = aggregateRunwayDrivers(
        AsyncResult.getOrElse(driverResult, () => []),
        seriesRows,
        isAllIn,
        today
    );
    const categoryBreakdown = needsCategoryDrivers
        ? aggregateRunwayDrivers(
              AsyncResult.getOrElse(categoryDriverResult, () => []),
              seriesRows,
              isAllIn,
              today
          )
        : breakdown;
    const computation = computeRunway({
        series: seriesRows,
        liquid,
        irregularMonthlyAmounts: categoryBreakdown.irregularMonthlyAmounts,
        isAllIn,
        referenceDate: today
    });

    return { computation, drivers: breakdown.drivers, series: seriesRows };
};

export const useRunwaySummaryQuery = (
    liquidBalanceMicroUnits: number,
    cryptoLiquidBalanceMicroUnits: number,
    isEnabled = true
): RunwayComputationInterface => {
    const isCryptoIncluded = useSetting('isRunwayCryptoIncluded');
    const defaultInstrumentId = useAtomValue(defaultInstrumentIdAtom);
    const today = useToday();
    const monthStart = startOfMonth(today).getTime();
    const seriesResult = useLiveAtomValue(
        isEnabled ? runwaySeriesAtom([defaultInstrumentId, isCryptoIncluded, monthStart]) : emptyRunwaySeriesAtom
    );
    const liquid = isCryptoIncluded ? liquidBalanceMicroUnits + cryptoLiquidBalanceMicroUnits : liquidBalanceMicroUnits;
    const seriesRows = fillRunwaySeriesMonths(
        AsyncResult.getOrElse(seriesResult, () => []),
        today
    );

    return computeRunway({
        series: seriesRows,
        liquid,
        irregularMonthlyAmounts: [],
        isAllIn: true,
        referenceDate: today
    });
};
