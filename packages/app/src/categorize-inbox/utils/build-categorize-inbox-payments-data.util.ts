import { isNotEmptyArray } from '@rnw-community/shared';

import { CategorizeInboxPaymentItemKindEnum } from '../enum/categorize-inbox-payment-item-kind.enum';

import { getCategorizeInboxRowPosition } from './get-categorize-inbox-row-position.util';
import { groupCategorizeInboxRowsByMonth } from './group-categorize-inbox-rows-by-month.util';

import type { CategorizeInboxPaymentListItemType } from '../interface/categorize-inbox-payment-list-item.type';
import type { CategorizeInboxRowInterface } from '@budgie/categorization';

export const buildCategorizeInboxPaymentsData = (rows: readonly CategorizeInboxRowInterface[]): CategorizeInboxPaymentListItemType[] => {
    const monthGroups = groupCategorizeInboxRowsByMonth(rows);
    const isOnePaymentPerMonth = monthGroups.every(group => group.rows.length === 1);
    const totalCount = isOnePaymentPerMonth ? rows.length : rows.length + monthGroups.length;
    const lastIndex = totalCount - 1;
    const items: CategorizeInboxPaymentListItemType[] = [];

    for (const group of monthGroups) {
        if (!isOnePaymentPerMonth) {
            items.push({
                kind: CategorizeInboxPaymentItemKindEnum.MONTH_HEADER,
                key: `month-${group.month.getTime()}`,
                group,
                position: getCategorizeInboxRowPosition(isNotEmptyArray(items), items.length < lastIndex)
            });
        }

        for (const row of group.rows) {
            items.push({
                kind: CategorizeInboxPaymentItemKindEnum.ROW,
                key: `row-${row.transactionId}`,
                row,
                position: getCategorizeInboxRowPosition(isNotEmptyArray(items), items.length < lastIndex)
            });
        }
    }

    return items;
};
