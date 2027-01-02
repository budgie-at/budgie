import { endOfMonth } from 'date-fns/endOfMonth';
import { isValid } from 'date-fns/isValid';
import { parseISO } from 'date-fns/parseISO';
import { subMonths } from 'date-fns/subMonths';

import { isDefined } from '@rnw-community/shared';

import { formatFinanceDay } from '../../tool/utils/format-finance-day.util';

const monthRange = (start: Date) => ({ from: formatFinanceDay(start), to: formatFinanceDay(endOfMonth(start)) });

export const resolveFinanceMonths = (matches: readonly RegExpMatchArray[], aliases: readonly string[], today: string) => {
    const now = parseISO(today);
    const sharedYear = matches[0].at(2) ?? matches.at(1)?.at(2);
    const months = matches.map(match => aliases.findIndex(names => names.split('|').includes(match[1].toLowerCase())));
    const oneYear = isDefined(matches[0].at(2)) !== isDefined(matches.at(1)?.at(2));
    const ambiguousYear = matches.length === 2 && oneYear && Math.abs(months[0] - months[1]) === aliases.length - 1;

    if (!isValid(now) || ambiguousYear || matches.some(match => isDefined(match[2]) && match[2].startsWith('0'))) {
        return null;
    }

    const ranges = months.map((month, index) => {
        const year = isDefined(sharedYear)
            ? Number(matches[index].at(2) ?? sharedYear)
            : now.getFullYear() - Number(month > now.getMonth());

        return monthRange(new Date(year, month, 1));
    });

    const [period, previousPeriod = monthRange(subMonths(parseISO(ranges[0].from), 1))] = ranges;

    if (period.from === previousPeriod.from || period.from > today || previousPeriod.from > today) {
        return null;
    }

    return { period, previousPeriod };
};
