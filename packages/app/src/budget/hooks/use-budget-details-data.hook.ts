import { getInclusiveEnd } from '@budgie/budget';
import { useMemo } from 'react';

import { isDefined } from '@rnw-community/shared';

import { useFormatDate } from '../../i18n/hook/use-format-date.hook';
import { useGetInstrumentByIdQuery } from '../../instrument/query/use-get-instrument-by-id.query';
import { useGetBudgetProjectionQuery } from '../query/use-get-budget-projection.query';
import { formatBudgetPeriodLabel } from '../utils/format-budget-period-label.util';
import { resolveBudgetWindow } from '../utils/resolve-budget-window.util';

import type { BudgetEntityInterface } from '@budgie/contracts';

export const useBudgetDetailsData = (budget: BudgetEntityInterface) => {
    const { formatMonthAndDay } = useFormatDate();
    const { projection, isLoading, isError, today } = useGetBudgetProjectionQuery(budget);
    const { instrument } = useGetInstrumentByIdQuery(budget.instrumentId);
    const { kind, period, periodStartDay, useLastDayOfMonth, periodAnchorDate, startsAt, endsAt } = budget;
    const todayTimestamp = today.getTime();
    const { periodStart, periodEnd } = useMemo(() => {
        const window = resolveBudgetWindow(
            { kind, period, periodStartDay, useLastDayOfMonth, periodAnchorDate, startsAt, endsAt },
            new Date(todayTimestamp)
        );

        return { periodStart: window.periodStart, periodEnd: getInclusiveEnd(window.nextPeriodStart) };
    }, [kind, period, periodStartDay, useLastDayOfMonth, periodAnchorDate, startsAt, endsAt, todayTimestamp]);

    return {
        projection,
        isLoading,
        isError,
        periodStart,
        periodEnd,
        currencySymbol: isDefined(instrument) ? instrument.symbol : '',
        dateLabel: formatBudgetPeriodLabel(budget, formatMonthAndDay)
    };
};
