import { DebtEventEntityTable, InstrumentMarketEventEntityTable } from '@budgie/contracts';
import { WealthSeriesService, formatUtcDay } from '@budgie/market';
import { useAtomValue } from '@effect/atom-react/Hooks';
import * as Option from 'effect/Option';
import * as AsyncResult from 'effect/reactivity/AsyncResult';

import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import { useLiveAtomValue } from '../../@generic/hook/use-live-atom-value.hook';
import { useToday } from '../../@generic/hook/use-today.hook';
import { databaseQueryFamily } from '../../@generic/utils/database-query-family.util';
import { ACCOUNT_CONVERTED_BALANCE_TABLES } from '../../account/constant/account-balance-tables.constant';
import { defaultInstrumentIdAtom } from '../../settings/constants/settings-atoms.constant';
import { WealthHistoryStatusEnum } from '../enum/wealth-history-status.enum';
import { useWealthRangeStartDay } from '../hook/use-wealth-range-start-day.hook';

import type { WealthRangeEnum } from '../enum/wealth-range.enum';
import type { NetWorthPointInterface } from '@budgie/market';

const EMPTY_POINT = { day: '', value: 0, assets: 0, liabilities: 0, isEstimated: false };

const getHistoryStatus = (firstDay: string | undefined, latestDay: string, fromDay: string | null) => {
    if (!isDefined(firstDay)) {
        return WealthHistoryStatusEnum.NONE;
    }

    return firstDay < latestDay || fromDay === latestDay ? WealthHistoryStatusEnum.AVAILABLE : WealthHistoryStatusEnum.STARTS_TODAY;
};

const sliceNetWorthSeries = (points: readonly NetWorthPointInterface[], fromDay: string | null): readonly NetWorthPointInterface[] => {
    if (!isDefined(fromDay) || !isNotEmptyArray(points)) {
        return points;
    }

    const lastPoint = points.at(-1);
    const effectiveFromDay = isDefined(lastPoint) && fromDay > lastPoint.day ? lastPoint.day : fromDay;
    const firstIndex = points.findIndex(point => point.day >= effectiveFromDay);

    return firstIndex <= 0 ? points : points.slice(firstIndex);
};

const netWorthSeriesAtom = databaseQueryFamily(
    [...ACCOUNT_CONVERTED_BALANCE_TABLES, DebtEventEntityTable, InstrumentMarketEventEntityTable],
    WealthSeriesService,
    (wealthSeriesService, [baseInstrumentId]: readonly [number, string]) => wealthSeriesService.loadNetWorth(baseInstrumentId, null)
);

export const useNetWorthSeriesQuery = (range: WealthRangeEnum) => {
    const defaultInstrumentId = useAtomValue(defaultInstrumentIdAtom);
    const utcToday = formatUtcDay(useToday());
    const rangeStartDay = useWealthRangeStartDay(range);
    const result = useLiveAtomValue(netWorthSeriesAtom([defaultInstrumentId, utcToday]));

    const allPoints = AsyncResult.getOrElse(result, () => []);
    const points = sliceNetWorthSeries(allPoints, rangeStartDay);
    const latestPoint = points.at(-1) ?? EMPTY_POINT;

    return {
        points,
        latestPoint,
        shownRange: range,
        shownStartDay: rangeStartDay,
        historyStatus:
            AsyncResult.isFailure(result) && Option.isNone(result.previousSuccess)
                ? WealthHistoryStatusEnum.UNAVAILABLE
                : getHistoryStatus(points.at(0)?.day, latestPoint.day, rangeStartDay),
        isLoading: AsyncResult.isInitial(result)
    };
};
