import { DebtEventEntityTable, InstrumentMarketEventEntityTable } from '@budgie/contracts';
import { WealthSeriesService } from '@budgie/market';
import { useAtomValue } from '@effect/atom-react/Hooks';
import * as Effect from 'effect/Effect';
import * as AsyncResult from 'effect/reactivity/AsyncResult';

import { useLiveAtomValue } from '../../@generic/hook/use-live-atom-value.hook';
import { databaseQueryFamily } from '../../@generic/utils/database-query-family.util';
import { ACCOUNT_CONVERTED_BALANCE_TABLES } from '../../account/constant/account-balance-tables.constant';
import { defaultInstrumentIdAtom } from '../../settings/constants/settings-atoms.constant';

import type { WealthRangeEnum } from '../enum/wealth-range.enum';

const netWorthSeriesAtom = databaseQueryFamily(
    [...ACCOUNT_CONVERTED_BALANCE_TABLES, DebtEventEntityTable, InstrumentMarketEventEntityTable],
    WealthSeriesService,
    (wealthSeriesService, [baseInstrumentId, range, fromDay]: readonly [number, WealthRangeEnum, string | null]) =>
        Effect.map(wealthSeriesService.loadNetWorth(baseInstrumentId, fromDay), points => ({ points, range, fromDay }))
);

export const useNetWorthSeriesQuery = (range: WealthRangeEnum, fromDay: string | null) => {
    const defaultInstrumentId = useAtomValue(defaultInstrumentIdAtom);
    const result = useLiveAtomValue(netWorthSeriesAtom([defaultInstrumentId, range, fromDay]));

    return {
        ...AsyncResult.getOrElse(result, () => ({ points: [], range, fromDay })),
        isLoading: AsyncResult.isInitial(result)
    };
};
