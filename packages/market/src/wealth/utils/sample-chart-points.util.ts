import { addYears } from 'date-fns/addYears';
import { format } from 'date-fns/format';
import { parseISO } from 'date-fns/parseISO';

import { isDefined } from '@rnw-community/shared';

import { dayToEpochDay } from '../../@generic/utils/day-to-epoch-day.util';

import type { SampledChartPointType } from '../interface/sampled-chart-point.type';
import type { WealthSeriesPointInterface } from '../interface/wealth-series-point.interface';

const DAY_FORMAT = 'yyyy-MM-dd';

const toIsoWeek = (day: string) => Math.floor((dayToEpochDay(day) + 3) / 7);

export const sampleChartPoints = <Point extends Pick<WealthSeriesPointInterface, 'day' | 'isEstimated'>>(
    points: readonly Point[]
): readonly SampledChartPointType<Point>[] => {
    const firstDay = points.at(0)?.day;
    const lastDay = points.at(-1)?.day;

    if (!isDefined(firstDay) || !isDefined(lastDay) || lastDay <= format(addYears(parseISO(firstDay), 1), DAY_FORMAT)) {
        return points.map(point => ({ ...point, isSpanEstimated: point.isEstimated }));
    }

    const sampled: SampledChartPointType<Point>[] = [];
    let isSpanEstimated = false;
    let currentWeek = toIsoWeek(firstDay);

    for (const [index, point] of points.entries()) {
        const next = points[index + 1];
        const nextWeek = isDefined(next) ? toIsoWeek(next.day) : null;

        isSpanEstimated ||= point.isEstimated;

        if (index === 0 || nextWeek !== currentWeek) {
            sampled.push({ ...point, isSpanEstimated });
            isSpanEstimated = false;
        }

        if (isDefined(nextWeek)) {
            currentWeek = nextWeek;
        }
    }

    return sampled;
};
