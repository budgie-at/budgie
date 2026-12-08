import { DebtEventEntityTable, InstrumentMarketEventEntityTable } from '@budgie/contracts';
import { WealthSeriesService } from '@budgie/market';
import { useAtomValue } from '@effect/atom-react/Hooks';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
import * as AsyncResult from 'effect/reactivity/AsyncResult';

import { isDefined } from '@rnw-community/shared';

import { useLiveAtomValue } from '../../@generic/hook/use-live-atom-value.hook';
import { databaseQueryFamily } from '../../@generic/utils/database-query-family.util';
import { ACCOUNT_CONVERTED_BALANCE_TABLES } from '../../account/constant/account-balance-tables.constant';
import { defaultInstrumentIdAtom } from '../../settings/constants/settings-atoms.constant';
import { WealthHistoryStatusEnum } from '../enum/wealth-history-status.enum';
import { useWealthRangeStartDay } from '../hook/use-wealth-range-start-day.hook';

import type { WealthRangeEnum } from '../enum/wealth-range.enum';

const EMPTY_POINT = { day: '', value: 0, assets: 0, liabilities: 0, isEstimated: false };

const getHistoryStatus = (firstDay: string | undefined, latestDay: string, fromDay: string | null) => {
    if (!isDefined(firstDay)) {
        return WealthHistoryStatusEnum.NONE;
    }

    return firstDay < latestDay || fromDay === latestDay ? WealthHistoryStatusEnum.AVAILABLE : WealthHistoryStatusEnum.STARTS_TODAY;
};

const netWorthSeriesAtom = databaseQueryFamily(
    [...ACCOUNT_CONVERTED_BALANCE_TABLES, DebtEventEntityTable, InstrumentMarketEventEntityTable],
    WealthSeriesService,
    (wealthSeriesService, [baseInstrumentId, range, fromDay]: readonly [number, WealthRangeEnum, string | null]) =>
        Effect.map(wealthSeriesService.loadNetWorth(baseInstrumentId, fromDay), points => ({ points, range, fromDay }))
);

export const useNetWorthSeriesQuery = (range: WealthRangeEnum) => {
    const defaultInstrumentId = useAtomValue(defaultInstrumentIdAtom);
    const rangeStartDay = useWealthRangeStartDay(range);
    const result = useLiveAtomValue(netWorthSeriesAtom([defaultInstrumentId, range, rangeStartDay]));

    const series = AsyncResult.getOrElse(result, () => ({ points: [], range, fromDay: rangeStartDay }));
    const latestPoint = series.points.at(-1) ?? EMPTY_POINT;

    return {
        points: series.points,
        latestPoint,
        shownRange: series.range,
        shownStartDay: series.fromDay,
        historyStatus:
            AsyncResult.isFailure(result) && Option.isNone(result.previousSuccess)
                ? WealthHistoryStatusEnum.UNAVAILABLE
                : getHistoryStatus(series.points.at(0)?.day, latestPoint.day, series.fromDay),
        isLoading: AsyncResult.isInitial(result)
    };
};
