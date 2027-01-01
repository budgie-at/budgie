import { isPositiveNumber } from '@rnw-community/shared';

import type { BudgetPeriodWindowInterface } from '../../period/interface/budget-period-window.interface';
import type { BudgetIncomeMonthInterface } from '../interface/budget-income-month.interface';

export const computeExpectedIncome = (
    months: readonly BudgetIncomeMonthInterface[],
    window: BudgetPeriodWindowInterface,
    rate: number | null
) => {
    const entries = months.flatMap(({ month, calendar }) =>
        [...calendar.entriesByDay.values(), ...calendar.forecastedEntriesByDay.values()]
            .flat()
            .filter(entry => {
                const entryTime = new Date(month.getFullYear(), month.getMonth(), entry.dayOfMonth).getTime();

                return entryTime >= window.periodStart.getTime() && entryTime < window.nextPeriodStart.getTime();
            })
    );

    return {
        amount: Math.round(entries.reduce((sum, entry) => sum + entry.latestAmount, 0) * (rate ?? 1)),
        hasRate: entries.every(entry => entry.hasRate && isPositiveNumber(rate))
    };
};
