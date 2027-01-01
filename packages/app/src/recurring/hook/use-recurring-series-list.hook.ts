import { RecurringService } from '@budgie/recurring';
import { useAtomRefresh } from '@effect/atom-react/Hooks';
import * as AsyncResult from 'effect/reactivity/AsyncResult';

import { useLiveAtomValue } from '../../@generic/hook/use-live-atom-value.hook';
import { databaseQueryFamily } from '../../@generic/utils/database-query-family.util';
import { RECURRING_READ_TABLES } from '../constant/recurring-read-tables.constant';

import { useRecurringNow } from './use-recurring-now.hook';

import type { RecurringSeriesListItemInterface } from '@budgie/recurring';
import type { EmptyFn } from '@rnw-community/shared';

const recurringSeriesListAtom = databaseQueryFamily(RECURRING_READ_TABLES, RecurringService, (recurringService, nowTime: number) =>
    recurringService.listSeries(new Date(nowTime))
);

export const useRecurringSeriesList = (): {
    readonly now: Date;
    readonly series: readonly RecurringSeriesListItemInterface[] | undefined;
    readonly isFailed: boolean;
    readonly retry: EmptyFn;
} => {
    const now = useRecurringNow();
    const atom = recurringSeriesListAtom(now.getTime());
    const result = useLiveAtomValue(atom);
    const retry = useAtomRefresh(atom);

    return { now, series: AsyncResult.isSuccess(result) ? result.value : void 0, isFailed: AsyncResult.isFailure(result), retry };
};
