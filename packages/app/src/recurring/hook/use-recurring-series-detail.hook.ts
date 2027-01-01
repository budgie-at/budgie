import { RecurringSeriesNotFoundError, RecurringService } from '@budgie/recurring';
import { useAtomRefresh } from '@effect/atom-react/Hooks';
import * as Option from 'effect/Option';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import * as Schema from 'effect/Schema';

import { useLiveAtomValue } from '../../@generic/hook/use-live-atom-value.hook';
import { databaseQueryFamily } from '../../@generic/utils/database-query-family.util';
import { RECURRING_READ_TABLES } from '../constant/recurring-read-tables.constant';

import { useRecurringNow } from './use-recurring-now.hook';

import type { RecurringSeriesDetailInterface } from '@budgie/recurring';
import type { EmptyFn } from '@rnw-community/shared';

const recurringSeriesDetailAtom = databaseQueryFamily(
    RECURRING_READ_TABLES,
    RecurringService,
    (recurringService, [seriesId, nowTime]: readonly [number, number]) => recurringService.getSeriesDetail(seriesId, new Date(nowTime))
);

export const useRecurringSeriesDetail = (
    seriesId: number
): {
    readonly detail: RecurringSeriesDetailInterface | undefined;
    readonly isNotFound: boolean;
    readonly isFailed: boolean;
    readonly retry: EmptyFn;
} => {
    const now = useRecurringNow();
    const atom = recurringSeriesDetailAtom([seriesId, now.getTime()]);
    const result = useLiveAtomValue(atom);
    const retry = useAtomRefresh(atom);
    const isNotFound = Option.exists(AsyncResult.error(result), Schema.is(RecurringSeriesNotFoundError));

    return {
        detail: AsyncResult.isSuccess(result) ? result.value : void 0,
        isNotFound,
        isFailed: AsyncResult.isFailure(result) && !isNotFound,
        retry
    };
};
