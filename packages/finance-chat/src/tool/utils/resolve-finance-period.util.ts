import { addDays } from 'date-fns/addDays';
import { endOfDay } from 'date-fns/endOfDay';
import { endOfMonth } from 'date-fns/endOfMonth';
import { endOfQuarter } from 'date-fns/endOfQuarter';
import { endOfWeek } from 'date-fns/endOfWeek';
import { endOfYear } from 'date-fns/endOfYear';
import { isAfter } from 'date-fns/isAfter';
import { parseISO } from 'date-fns/parseISO';
import { startOfDay } from 'date-fns/startOfDay';
import { startOfMonth } from 'date-fns/startOfMonth';
import { startOfQuarter } from 'date-fns/startOfQuarter';
import { startOfWeek } from 'date-fns/startOfWeek';
import { startOfYear } from 'date-fns/startOfYear';
import { subMonths } from 'date-fns/subMonths';
import { subQuarters } from 'date-fns/subQuarters';
import { subWeeks } from 'date-fns/subWeeks';
import { subYears } from 'date-fns/subYears';

import { isString } from '@rnw-community/shared';

import { FinancePeriodEnum } from '../../engine/enum/finance-period.enum';

import { formatFinancePeriodLabel } from './format-finance-period-label.util';

import type { FinancePeriod } from '../../engine/constant/finance-period-schema.constant';
import type { ResolvedFinancePeriodInterface } from '../interface/resolved-finance-period.interface';

const WEEK_OPTIONS = { weekStartsOn: 1 } as const;

const toDate = (from: Date, to: Date): Omit<ResolvedFinancePeriodInterface, 'label'> => ({ from, to, isToDate: true });

const complete = (from: Date, end: (date: Date) => Date): Omit<ResolvedFinancePeriodInterface, 'label'> => ({
    from,
    to: end(from),
    isToDate: false
});

const PRESET_RANGES = {
    [FinancePeriodEnum.THIS_WEEK]: now => toDate(startOfWeek(now, WEEK_OPTIONS), endOfWeek(now, WEEK_OPTIONS)),
    [FinancePeriodEnum.LAST_WEEK]: now => complete(startOfWeek(subWeeks(now, 1), WEEK_OPTIONS), date => endOfWeek(date, WEEK_OPTIONS)),
    [FinancePeriodEnum.THIS_MONTH]: now => toDate(startOfMonth(now), endOfMonth(now)),
    [FinancePeriodEnum.LAST_MONTH]: now => complete(startOfMonth(subMonths(now, 1)), endOfMonth),
    [FinancePeriodEnum.THIS_QUARTER]: now => toDate(startOfQuarter(now), endOfQuarter(now)),
    [FinancePeriodEnum.LAST_QUARTER]: now => complete(startOfQuarter(subQuarters(now, 1)), endOfQuarter),
    [FinancePeriodEnum.THIS_YEAR]: now => toDate(startOfYear(now), endOfYear(now)),
    [FinancePeriodEnum.LAST_YEAR]: now => complete(startOfYear(subYears(now, 1)), endOfYear)
} as const satisfies Record<Extract<FinancePeriod, string>, (now: Date) => Omit<ResolvedFinancePeriodInterface, 'label'>>;

const buildRange = (period: FinancePeriod, now: Date): Omit<ResolvedFinancePeriodInterface, 'label'> => {
    if (isString(period)) {
        return PRESET_RANGES[period](now);
    }

    if ('days' in period) {
        return toDate(startOfDay(addDays(now, 1 - period.days)), endOfDay(now));
    }

    const endOfToday = endOfDay(now);
    const requestedStart = startOfDay(parseISO(period.from));
    const requestedEnd = endOfDay(parseISO(period.to));
    const isClamped = isAfter(requestedEnd, endOfToday) && !isAfter(requestedStart, endOfToday);

    return { from: requestedStart, to: isClamped ? endOfToday : requestedEnd, isToDate: isClamped };
};

export const resolveFinancePeriod = (period: FinancePeriod, now: Date): ResolvedFinancePeriodInterface => {
    const range = buildRange(period, now);

    return { ...range, label: formatFinancePeriodLabel(range.from, range.to) };
};
