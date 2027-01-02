import { FinanceChatToolEnum, FinanceChatVisualKindEnum } from '@budgie/finance-chat';
import { msg } from '@lingui/core/macro';

import { isDefined } from '@rnw-community/shared';

import type { FinanceChatTableContextInterface } from '../interface/finance-chat-table-context.interface';
import type { FinanceChatTableInterface } from '../interface/finance-chat-table.interface';
import type { FinanceChatVisual } from '@budgie/finance-chat';

const NO_VALUE = '—';

const buildAmountsTable = (
    tool: FinanceChatToolEnum,
    { rows, symbol }: Extract<FinanceChatVisual, { readonly kind: FinanceChatVisualKindEnum.AMOUNTS }>,
    { translate, formatAmount, formatDate }: FinanceChatTableContextInterface
): FinanceChatTableInterface => {
    if (tool === FinanceChatToolEnum.BUDGET_STATUS) {
        return {
            headers: [translate(msg`Budget`), translate(msg`Spent`), translate(msg`Limit`)],
            rows: rows.map(({ title, amount, limit }, index) => ({
                title: index === 0 && rows.length > 1 ? translate(msg`Total`) : title,
                values: [formatAmount(amount, symbol), isDefined(limit) ? formatAmount(limit, symbol) : NO_VALUE]
            }))
        };
    }

    if (tool === FinanceChatToolEnum.RECURRING_CHARGES) {
        return {
            headers: [translate(msg`Name`), translate(msg`Date`), translate(msg`Amount`)],
            rows: rows.map(({ title, amount, dueDate }) => ({
                title,
                values: [isDefined(dueDate) ? formatDate(dueDate) : NO_VALUE, formatAmount(amount, symbol)]
            }))
        };
    }

    return {
        headers: [translate(msg`Name`), translate(msg`Amount`)],
        rows: rows.map(({ title, amount }) => ({ title, values: [formatAmount(amount, symbol)] }))
    };
};

export const buildFinanceChatTable = (
    tool: FinanceChatToolEnum,
    visual: FinanceChatVisual,
    context: FinanceChatTableContextInterface
): FinanceChatTableInterface => {
    const { translate, formatAmount, formatMonth } = context;

    if (visual.kind === FinanceChatVisualKindEnum.AMOUNTS) {
        return buildAmountsTable(tool, visual, context);
    }

    if (visual.kind === FinanceChatVisualKindEnum.SAVINGS) {
        return {
            headers: [translate(msg`Month`), translate(msg`Savings`)],
            rows: visual.points.map(({ label, formatted }) => ({ title: label, values: [formatted] }))
        };
    }

    const { months, symbol, showIncome } = visual;

    return {
        headers: [translate(msg`Month`), translate(msg`Expenses`), ...(showIncome ? [translate(msg`Income`)] : [])],
        rows: months.map(({ month, expense, income }, index) => {
            const monthLabel = formatMonth(month);

            return {
                title: index === months.length - 1 ? translate(msg`${monthLabel} (month to date)`) : monthLabel,
                values: [formatAmount(expense, symbol), ...(showIncome ? [formatAmount(income, symbol)] : [])]
            };
        })
    };
};
