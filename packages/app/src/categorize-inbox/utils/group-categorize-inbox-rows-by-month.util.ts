import { startOfMonth } from 'date-fns/startOfMonth';

import { isDefined } from '@rnw-community/shared';

import type { CategorizeInboxMonthGroupInterface } from '../interface/categorize-inbox-month-group.interface';
import type { CategorizeInboxRowInterface } from '@budgie/categorization';

const toLocalMonthKey = (date: Date): string => {
    const month = date.getMonth() + 1;

    return `${String(date.getFullYear()).padStart(4, '0')}-${month < 10 ? `0${month}` : month}`;
};

export const groupCategorizeInboxRowsByMonth = (rows: readonly CategorizeInboxRowInterface[]): CategorizeInboxMonthGroupInterface[] => {
    const rowsByMonth = new Map<string, CategorizeInboxRowInterface[]>();
    const sortedRows = [...rows].sort((left, right) => right.operatedAt.getTime() - left.operatedAt.getTime());

    for (const row of sortedRows) {
        const monthKey = toLocalMonthKey(row.operatedAt);
        const existing = rowsByMonth.get(monthKey);

        if (isDefined(existing)) {
            existing.push(row);
        } else {
            rowsByMonth.set(monthKey, [row]);
        }
    }

    return [...rowsByMonth.values()].map(monthRows => ({ month: startOfMonth(monthRows[0].operatedAt), rows: monthRows }));
};
