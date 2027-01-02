import { FinanceChatToolEnum, FinanceChatVisualKindEnum, FinanceGroupByEnum } from '@budgie/finance-chat';
import { msg } from '@lingui/core/macro';

import { isDefined } from '@rnw-community/shared';

import type { FinanceChatTableContextInterface } from '../interface/finance-chat-table-context.interface';
import type { FinanceChatTableRowInterface } from '../interface/finance-chat-table-row.interface';
import type { FinanceChatTableInterface } from '../interface/finance-chat-table.interface';
import type { FinanceChatSourceInterface, FinanceChatVisual, FinanceChatVisualAmountInterface } from '@budgie/finance-chat';
import type { MessageDescriptor } from '@lingui/core';

type AmountsVisual = Extract<FinanceChatVisual, { readonly kind: FinanceChatVisualKindEnum.AMOUNTS }>;

const NO_VALUE = '—';
const GROUP_HEADER: Record<FinanceGroupByEnum, MessageDescriptor> = {
    [FinanceGroupByEnum.CATEGORY]: msg`Category`,
    [FinanceGroupByEnum.MERCHANT]: msg`Merchant`,
    [FinanceGroupByEnum.ACCOUNT]: msg`Account`,
    [FinanceGroupByEnum.TAG]: msg`Tag`
};

const buildRow = (title: string, values: readonly string[]): FinanceChatTableRowInterface => ({ title, values, overLimit: null });

const buildBudgetTable = (
    { rows, other, symbol }: AmountsVisual,
    { translate, formatAmount }: FinanceChatTableContextInterface
): FinanceChatTableInterface => {
    const limitHeader = translate(msg`Limit`);
    const buildBudgetRow = ({ title, amount, limit }: FinanceChatVisualAmountInterface): FinanceChatTableRowInterface => {
        if (!isDefined(limit)) {
            return buildRow(title, [formatAmount(amount, symbol), NO_VALUE]);
        }

        const formattedDifference = formatAmount(amount - limit, symbol);

        return {
            title,
            values: [formatAmount(amount, symbol), formatAmount(limit, symbol)],
            overLimit: amount > limit ? translate(msg`${formattedDifference} over limit`) : null
        };
    };
    const [first, ...categories] = rows;
    const hasCategories = rows.length > 1 || isDefined(other);

    return {
        headers: [translate(msg`Budget`), translate(msg`Spent`), limitHeader],
        mutedHeader: limitHeader,
        overall: hasCategories && isDefined(first) ? buildBudgetRow({ ...first, title: translate(msg`Overall budget`) }) : null,
        rows: (hasCategories ? [...categories, other].filter(isDefined) : rows).map(buildBudgetRow),
        total: null
    };
};

const buildRecurringTable = (
    { rows, symbol }: AmountsVisual,
    { translate, formatAmount, formatDate }: FinanceChatTableContextInterface
): FinanceChatTableInterface => {
    const dateHeader = translate(msg`Date`);

    return {
        headers: [translate(msg`Name`), dateHeader, translate(msg`Amount`)],
        mutedHeader: dateHeader,
        overall: null,
        rows: rows.map(({ title, amount, dueDate }) =>
            buildRow(title, [isDefined(dueDate) ? formatDate(dueDate) : NO_VALUE, formatAmount(amount, symbol)])
        ),
        total: null
    };
};

const buildAmountsTable = (
    { rows, total, symbol }: AmountsVisual,
    groupBy: FinanceGroupByEnum | undefined,
    { translate, formatAmount }: FinanceChatTableContextInterface
): FinanceChatTableInterface => ({
    headers: [translate(isDefined(groupBy) ? GROUP_HEADER[groupBy] : msg`Name`), translate(msg`Amount`)],
    mutedHeader: null,
    overall: null,
    rows: rows.map(({ title, amount }) => buildRow(title, [formatAmount(amount, symbol)])),
    total: isDefined(total) && rows.length > 1 ? buildRow(translate(msg`Total`), [formatAmount(total, symbol)]) : null
});

export const buildFinanceChatTable = (
    { tool, spendingScope }: Pick<FinanceChatSourceInterface, 'tool' | 'spendingScope'>,
    visual: FinanceChatVisual,
    context: FinanceChatTableContextInterface
): FinanceChatTableInterface => {
    const { translate, formatAmount, formatMonth } = context;

    if (visual.kind === FinanceChatVisualKindEnum.AMOUNTS) {
        if (tool === FinanceChatToolEnum.BUDGET_STATUS) {
            return buildBudgetTable(visual, context);
        }

        return tool === FinanceChatToolEnum.RECURRING_CHARGES
            ? buildRecurringTable(visual, context)
            : buildAmountsTable(visual, spendingScope?.groupBy, context);
    }

    if (visual.kind === FinanceChatVisualKindEnum.SAVINGS) {
        return {
            headers: [translate(msg`Month`), translate(msg`Savings`)],
            mutedHeader: null,
            overall: null,
            rows: visual.points.map(({ label, formatted }) => buildRow(label, [formatted])),
            total: null
        };
    }

    const { months, symbol, showIncome } = visual;

    return {
        headers: [translate(msg`Month`), translate(msg`Expenses`), ...(showIncome ? [translate(msg`Income`)] : [])],
        mutedHeader: null,
        overall: null,
        rows: months.map(({ month, expense, income }) =>
            buildRow(formatMonth(month), [formatAmount(expense, symbol), ...(showIncome ? [formatAmount(income, symbol)] : [])])
        ),
        total: null
    };
};
