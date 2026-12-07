import { addYears } from 'date-fns/addYears';
import { format } from 'date-fns/format';
import { parseISO } from 'date-fns/parseISO';
import { startOfISOWeek } from 'date-fns/startOfISOWeek';

import { isDefined } from '@rnw-community/shared';

import type { WealthSeriesPointInterface } from '../interface/wealth-series-point.interface';

const DAY_FORMAT = 'yyyy-MM-dd';

const toIsoWeekStart = (day: string) => format(startOfISOWeek(parseISO(day)), DAY_FORMAT);

export const sampleChartPoints = <Point extends Pick<WealthSeriesPointInterface, 'day'>>(points: readonly Point[]): readonly Point[] => {
    const firstDay = points.at(0)?.day;
    const lastDay = points.at(-1)?.day;

    if (!isDefined(firstDay) || !isDefined(lastDay) || lastDay <= format(addYears(parseISO(firstDay), 1), DAY_FORMAT)) {
        return points;
    }

    return points.filter((point, index) => {
        const next = points[index + 1];

        return index === 0 || !isDefined(next) || toIsoWeekStart(next.day) !== toIsoWeekStart(point.day);
    });
};
