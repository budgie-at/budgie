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
const BLANK_VALUE = '';
const GROUP_HEADER: Record<FinanceGroupByEnum, MessageDescriptor> = {
    [FinanceGroupByEnum.CATEGORY]: msg`Category`,
    [FinanceGroupByEnum.MERCHANT]: msg`Merchant`,
    [FinanceGroupByEnum.ACCOUNT]: msg`Account`,
    [FinanceGroupByEnum.TAG]: msg`Tag`
};

const buildRow = (title: string, values: readonly string[]): FinanceChatTableRowInterface => ({ title, values, overLimit: null });

const buildTotal = (
    { rows, total, symbol }: AmountsVisual,
    title: string,
    leadingValues: readonly string[],
    { formatAmount }: FinanceChatTableContextInterface
): FinanceChatTableRowInterface | null =>
    isDefined(total) && rows.length > 1 ? buildRow(title, [...leadingValues, formatAmount(total, symbol)]) : null;

const buildBudgetTable = (
    { rows, other, symbol }: AmountsVisual,
    resolvedNames: readonly string[],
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
    const isCategoryColumn = hasCategories || resolvedNames.length > 1;

    return {
        headers: [translate(isCategoryColumn ? msg`Category` : msg`Budget`), translate(msg`Spent`), limitHeader],
        mutedHeader: limitHeader,
        overall: hasCategories && isDefined(first) ? buildBudgetRow({ ...first, title: translate(msg`Overall budget`) }) : null,
        rows: (hasCategories ? [...categories, other].filter(isDefined) : rows).map(buildBudgetRow),
        total: null,
        collapsedTotal: null
    };
};

const buildRecurringTable = (visual: AmountsVisual, context: FinanceChatTableContextInterface): FinanceChatTableInterface => {
    const { rows, symbol } = visual;
    const { translate, formatAmount, formatDate } = context;
    const rowCount = rows.length;
    const dateHeader = translate(msg`Date`);

    return {
        headers: [translate(msg`Name`), dateHeader, translate(msg`Amount`)],
        mutedHeader: dateHeader,
        overall: null,
        rows: rows.map(({ title, amount, dueDate }) =>
            buildRow(title, [isDefined(dueDate) ? formatDate(dueDate) : NO_VALUE, formatAmount(amount, symbol)])
        ),
        total: buildTotal(visual, translate(msg`Total due`), [BLANK_VALUE], context),
        collapsedTotal: buildTotal(visual, translate(msg`Total due for all ${rowCount}`), [BLANK_VALUE], context)
    };
};

const buildVerifiedTable = ({ rows, symbol }: AmountsVisual, context: FinanceChatTableContextInterface): FinanceChatTableInterface => ({
    headers: [context.translate(msg`Details`), context.translate(msg`Amount`)],
    mutedHeader: null,
    overall: null,
    rows: rows.map(({ title, amount, formatted }) => buildRow(title, [formatted ?? context.formatAmount(amount, symbol)])),
    total: null,
    collapsedTotal: null
});

const buildAmountsTable = (
    visual: AmountsVisual,
    groupBy: FinanceGroupByEnum | undefined,
    context: FinanceChatTableContextInterface
): FinanceChatTableInterface => {
    const { rows, symbol } = visual;
    const { translate, formatAmount } = context;
    const rowCount = rows.length;

    return {
        headers: [translate(isDefined(groupBy) ? GROUP_HEADER[groupBy] : msg`Name`), translate(msg`Amount`)],
        mutedHeader: null,
        overall: null,
        rows: rows.map(({ title, amount }) => buildRow(title, [formatAmount(amount, symbol)])),
        total: buildTotal(visual, translate(msg`Total`), [], context),
        collapsedTotal: buildTotal(visual, translate(msg`Total for all ${rowCount}`), [], context)
    };
};

export const buildFinanceChatTable = (
    { tool, resolvedNames, spendingScope }: Pick<FinanceChatSourceInterface, 'tool' | 'resolvedNames' | 'spendingScope'>,
    visual: FinanceChatVisual,
    context: FinanceChatTableContextInterface
): FinanceChatTableInterface => {
    const { translate, formatAmount, formatMonth } = context;

    if (visual.kind === FinanceChatVisualKindEnum.AMOUNTS) {
        if (isDefined(visual.tableSummary)) {
            return buildVerifiedTable(visual, context);
        }

        if (tool === FinanceChatToolEnum.BUDGET_STATUS) {
            return buildBudgetTable(visual, resolvedNames, context);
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
            total: null,
            collapsedTotal: null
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
        total: null,
        collapsedTotal: null
    };
};
