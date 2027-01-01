import { addMonths } from 'date-fns/addMonths';
import { differenceInCalendarMonths } from 'date-fns/differenceInCalendarMonths';
import { format } from 'date-fns/format';

import { isDefined } from '@rnw-community/shared';

import type { RunwaySeriesRowInterface } from '@budgie/contracts';

const MAX_MONTHS_BETWEEN_ROWS = 6;

const toDate = (month: string): Date => new Date(`${month}-01T00:00:00`);

export const fillRunwaySeriesMonths = (series: readonly RunwaySeriesRowInterface[], referenceDate: Date): RunwaySeriesRowInterface[] => {
    const lastRow = series.at(-1);
    const firstRow = series.findLast(
        (row, index) =>
            index === 0 || differenceInCalendarMonths(toDate(row.month), toDate(series[index - 1].month)) > MAX_MONTHS_BETWEEN_ROWS
    );

    if (
        !isDefined(firstRow) ||
        !isDefined(lastRow) ||
        differenceInCalendarMonths(referenceDate, toDate(lastRow.month)) > MAX_MONTHS_BETWEEN_ROWS
    ) {
        return [];
    }

    const firstDate = toDate(firstRow.month);
    const rowByMonth = new Map(series.map(row => [row.month, row]));

    return Array.from({ length: Math.max(differenceInCalendarMonths(referenceDate, firstDate), 0) }, (_, offset) => {
        const month = format(addMonths(firstDate, offset), 'yyyy-MM');

        return rowByMonth.get(month) ?? { month, income: 0, expense: 0 };
    });
};
