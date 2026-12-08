import { DebtEventEntityTable, InstrumentMarketEventEntityTable } from '@budgie/contracts';
import { WealthSeriesService } from '@budgie/market';
import { useAtomValue } from '@effect/atom-react/Hooks';
import * as AsyncResult from 'effect/reactivity/AsyncResult';

import { useLiveAtomValue } from '../../@generic/hook/use-live-atom-value.hook';
import { databaseQueryFamily } from '../../@generic/utils/database-query-family.util';
import { ACCOUNT_CONVERTED_BALANCE_TABLES } from '../../account/constant/account-balance-tables.constant';
import { defaultInstrumentIdAtom } from '../../settings/constants/settings-atoms.constant';

const netWorthSeriesAtom = databaseQueryFamily(
    [...ACCOUNT_CONVERTED_BALANCE_TABLES, DebtEventEntityTable, InstrumentMarketEventEntityTable],
    WealthSeriesService,
    (wealthSeriesService, [baseInstrumentId, fromDay]: readonly [number, string | null]) =>
        wealthSeriesService.loadNetWorth(baseInstrumentId, fromDay)
);

export const useNetWorthSeriesQuery = (fromDay: string | null) => {
    const defaultInstrumentId = useAtomValue(defaultInstrumentIdAtom);
    const result = useLiveAtomValue(netWorthSeriesAtom([defaultInstrumentId, fromDay]));

    return { points: AsyncResult.getOrElse(result, () => []), isLoading: AsyncResult.isInitial(result) };
};
