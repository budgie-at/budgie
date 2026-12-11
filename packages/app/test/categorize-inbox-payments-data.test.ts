import { TransactionTypeEnum } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';

import { CategorizeInboxPaymentItemKindEnum } from '../src/categorize-inbox/enum/categorize-inbox-payment-item-kind.enum';
import { buildCategorizeInboxPaymentsData } from '../src/categorize-inbox/utils/build-categorize-inbox-payments-data.util';
import { groupCategorizeInboxRowsByMonth } from '../src/categorize-inbox/utils/group-categorize-inbox-rows-by-month.util';
import { TransactionListRowPositionEnum } from '../src/transaction/enum/transaction-list-row-position.enum';

import type { CategorizeInboxRowInterface } from '@budgie/categorization';

const createPaymentRow = (transactionId: number, operatedAt: Date): CategorizeInboxRowInterface => ({
    transactionId,
    type: TransactionTypeEnum.EXPENSE,
    title: 'Coffee Shop',
    operatedAt,
    amount: 500,
    baseAmount: 500,
    baseInstrumentId: 1,
    instrumentSymbol: '$',
    mccCategoryId: null,
    categoryId: null,
    tagIds: [],
    mcc: null,
    toIban: null
});

describe('groupCategorizeInboxRowsByMonth', () => {
    it('groups rows by local month in descending chronological order', () => {
        const earlyYearDate = new Date(0);
        earlyYearDate.setFullYear(42, 0, 15);
        earlyYearDate.setHours(12, 0, 0, 0);

        const groups = groupCategorizeInboxRowsByMonth([
            createPaymentRow(1, new Date(2026, 0, 5, 10, 0)),
            createPaymentRow(2, new Date(2026, 2, 12, 9, 0)),
            createPaymentRow(3, new Date(2026, 2, 20, 14, 0)),
            createPaymentRow(4, new Date(2025, 11, 31, 23, 30)),
            createPaymentRow(5, earlyYearDate)
        ]);

        expect(groups.map(group => [group.month.getFullYear(), group.month.getMonth(), group.rows.map(row => row.transactionId)])).toEqual([
            [2026, 2, [3, 2]],
            [2026, 0, [1]],
            [2025, 11, [4]],
            [42, 0, [5]]
        ]);
    });
});

describe('buildCategorizeInboxPaymentsData', () => {
    it('omits month headers when every month has a single payment', () => {
        const items = buildCategorizeInboxPaymentsData([
            createPaymentRow(10, new Date(2026, 1, 15, 12, 0)),
            createPaymentRow(20, new Date(2026, 2, 15, 12, 0))
        ]);

        expect(items.map(item => [item.kind, item.key, item.position])).toEqual([
            [CategorizeInboxPaymentItemKindEnum.ROW, 'row-20', TransactionListRowPositionEnum.FIRST],
            [CategorizeInboxPaymentItemKindEnum.ROW, 'row-10', TransactionListRowPositionEnum.LAST]
        ]);
    });

    it('emits month headers before each month group when any month has multiple payments', () => {
        const march = new Date(2026, 2, 1, 0, 0).getTime();
        const january = new Date(2026, 0, 1, 0, 0).getTime();
        const items = buildCategorizeInboxPaymentsData([
            createPaymentRow(1, new Date(2026, 0, 5, 10, 0)),
            createPaymentRow(2, new Date(2026, 2, 12, 9, 0)),
            createPaymentRow(3, new Date(2026, 2, 20, 14, 0))
        ]);

        expect(items.map(item => [item.kind, item.key, item.position])).toEqual([
            [CategorizeInboxPaymentItemKindEnum.MONTH_HEADER, `month-${march}`, TransactionListRowPositionEnum.FIRST],
            [CategorizeInboxPaymentItemKindEnum.ROW, 'row-3', TransactionListRowPositionEnum.MIDDLE],
            [CategorizeInboxPaymentItemKindEnum.ROW, 'row-2', TransactionListRowPositionEnum.MIDDLE],
            [CategorizeInboxPaymentItemKindEnum.MONTH_HEADER, `month-${january}`, TransactionListRowPositionEnum.MIDDLE],
            [CategorizeInboxPaymentItemKindEnum.ROW, 'row-1', TransactionListRowPositionEnum.LAST]
        ]);
    });
});
