import { RecurringSeriesKindEnum } from '@budgie/contracts';
import { RecurringService } from '@budgie/recurring';
import { addDays } from 'date-fns/addDays';
import { eachMonthOfInterval } from 'date-fns/eachMonthOfInterval';
import { startOfDay } from 'date-fns/startOfDay';
import { startOfMonth } from 'date-fns/startOfMonth';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { buildRecurringSummary } from '../../recurring/utils/build-recurring-summary.util';

import type { FinanceQueryRecurringChargesInterface } from '../interface/finance-query-recurring-charges.interface';
import type { RecurringUpcomingChargeInterface } from '@budgie/contracts';

export class RecurringQueryService extends Context.Service<RecurringQueryService>()('@budgie/app/RecurringQueryService', {
    make: Effect.gen(function* () {
        const recurringService = yield* RecurringService;

        return {
            upcoming: Effect.fn('RecurringQueryService.upcoming')(function* (now: Date, days: number) {
                const today = startOfDay(now);
                const until = addDays(today, days);
                const calendars = yield* Effect.forEach(
                    eachMonthOfInterval({ start: startOfMonth(today), end: startOfMonth(until) }),
                    month =>
                        Effect.map(recurringService.calendar(month.getFullYear(), month.getMonth(), now), calendar => ({ month, calendar }))
                );
                const charges: readonly RecurringUpcomingChargeInterface[] = calendars
                    .flatMap(({ month, calendar }) =>
                        [...calendar.forecastedEntriesByDay.values()].flat().map(entry => ({
                            date: new Date(month.getFullYear(), month.getMonth(), entry.dayOfMonth),
                            title: entry.title,
                            amount: entry.latestAmount,
                            hasRate: entry.hasRate
                        }))
                    )
                    .filter(charge => charge.date >= today && charge.date < until)
                    .sort((first, second) => first.date.getTime() - second.date.getTime());

                return charges;
            }),

            charges: Effect.fn('RecurringQueryService.charges')(function* (now: Date) {
                const series = yield* recurringService.listSeries(now);
                const result: FinanceQueryRecurringChargesInterface = {
                    charges: series.filter(item => item.isActive && item.kind === RecurringSeriesKindEnum.EXPENSE),
                    summary: buildRecurringSummary(series, now)
                };

                return result;
            })
        };
    })
}) {
    static readonly layer = Layer.effect(RecurringQueryService, RecurringQueryService.make).pipe(Layer.provide([RecurringService.layer]));
}
