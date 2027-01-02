import { FinanceChatToolEnum, FinanceChatVisualKindEnum } from '@budgie/finance-chat';
import { describe, expect, it } from '@effect/vitest';

import { buildFinanceChatTable } from '../src/finance-chat/utils/build-finance-chat-table.util';

import type { FinanceChatTableContextInterface } from '../src/finance-chat/interface/finance-chat-table-context.interface';
import type { FinanceChatVisual } from '@budgie/finance-chat';

const context: FinanceChatTableContextInterface = {
    translate: ({ message = '', values = {} }) =>
        Object.entries(values).reduce((text, [name, value]) => text.replace(`{${name}}`, String(value)), message),
    formatAmount: (microUnits, symbol) => `${symbol}${microUnits}`,
    formatMonth: month => `month ${month}`,
    formatDate: date => `day ${date.getDate()}`
};
const months = [
    { month: '2026-05', expense: 300, income: 0 },
    { month: '2026-06', expense: 120, income: 500 }
];
const buildMonths = (showIncome: boolean) =>
    buildFinanceChatTable(
        FinanceChatToolEnum.SPENDING_TREND,
        { kind: FinanceChatVisualKindEnum.MONTHS, symbol: '€', months, average: 300, showIncome },
        context
    );
const buildAmounts = (
    tool: FinanceChatToolEnum,
    rows: Extract<FinanceChatVisual, { readonly kind: FinanceChatVisualKindEnum.AMOUNTS }>['rows']
) => buildFinanceChatTable(tool, { kind: FinanceChatVisualKindEnum.AMOUNTS, symbol: '€', rows }, context);

describe('buildFinanceChatTable', () => {
    it('keeps the stored savings labels and amounts unchanged', () => {
        const points = [
            { date: '2026-05-01', amount: -50_000_000, label: 'May 2026', formatted: '-€50.00', partial: false },
            { date: '2026-06-01', amount: 20_000_000, label: 'June 2026 (month to date)', formatted: '€20.00', partial: true }
        ];

        expect(
            buildFinanceChatTable(
                FinanceChatToolEnum.SPENDING_TREND,
                { kind: FinanceChatVisualKindEnum.SAVINGS, symbol: '$', summary: 'Actual savings', points },
                context
            )
        ).toEqual({
            headers: ['Month', 'Savings'],
            rows: [
                { title: 'May 2026', values: ['-€50.00'] },
                { title: 'June 2026 (month to date)', values: ['€20.00'] }
            ]
        });
    });

    it('marks the unfinished month and keeps months without income', () => {
        expect(buildMonths(true)).toEqual({
            headers: ['Month', 'Expenses', 'Income'],
            rows: [
                { title: 'month 2026-05', values: ['€300', '€0'] },
                { title: 'month 2026-06 (month to date)', values: ['€120', '€500'] }
            ]
        });
    });

    it('leaves income out of a filtered spending trend', () => {
        const { headers, rows } = buildMonths(false);

        expect(headers).toEqual(['Month', 'Expenses']);
        expect(rows.map(row => row.values)).toEqual([['€300'], ['€120']]);
    });

    it('shows spent and limit separately and names the whole budget as the total', () => {
        const budget = { title: 'Household', amount: 800, limit: 1000 };

        expect(buildAmounts(FinanceChatToolEnum.BUDGET_STATUS, [budget, { title: 'Groceries', amount: 499, limit: 500 }])).toEqual({
            headers: ['Budget', 'Spent', 'Limit'],
            rows: [
                { title: 'Total', values: ['€800', '€1000'] },
                { title: 'Groceries', values: ['€499', '€500'] }
            ]
        });
        expect(buildAmounts(FinanceChatToolEnum.BUDGET_STATUS, [budget]).rows[0]?.title).toBe('Household');
    });

    it('gives upcoming payments a date column', () => {
        const rent = { title: 'Rent', amount: 900, limit: null, dueDate: new Date(2026, 5, 20) };

        expect(buildAmounts(FinanceChatToolEnum.RECURRING_CHARGES, [rent])).toEqual({
            headers: ['Name', 'Date', 'Amount'],
            rows: [{ title: 'Rent', values: ['day 20', '€900'] }]
        });
    });

    it('lists every spending group with its amount', () => {
        const rows = Array.from({ length: 20 }, (_, index) => ({ title: `Group ${index}`, amount: index, limit: null }));

        expect(buildAmounts(FinanceChatToolEnum.SPENDING_SUMMARY, rows).rows).toHaveLength(20);
    });
});
