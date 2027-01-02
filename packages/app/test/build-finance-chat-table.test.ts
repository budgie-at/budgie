import { SpendingKindEnum } from '@budgie/contracts';
import { FinanceChatToolEnum, FinanceChatVisualKindEnum, FinanceGroupByEnum } from '@budgie/finance-chat';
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
        { tool: FinanceChatToolEnum.SPENDING_TREND },
        { kind: FinanceChatVisualKindEnum.MONTHS, symbol: '€', months, average: 300, showIncome },
        context
    );
const buildAmounts = (
    tool: FinanceChatToolEnum,
    visual: Omit<Extract<FinanceChatVisual, { readonly kind: FinanceChatVisualKindEnum.AMOUNTS }>, 'kind' | 'symbol'>
) => buildFinanceChatTable({ tool }, { kind: FinanceChatVisualKindEnum.AMOUNTS, symbol: '€', ...visual }, context);
const row = (title: string, ...values: readonly string[]) => ({ title, values, overLimit: null });

describe('buildFinanceChatTable', () => {
    it('keeps the stored savings labels and amounts unchanged', () => {
        const points = [
            { date: '2026-05-01', amount: -50_000_000, label: 'May 2026', formatted: '-€50.00', partial: false },
            { date: '2026-06-01', amount: 20_000_000, label: 'June 2026 (month to date)', formatted: '€20.00', partial: true }
        ];

        expect(
            buildFinanceChatTable(
                { tool: FinanceChatToolEnum.SPENDING_TREND },
                { kind: FinanceChatVisualKindEnum.SAVINGS, symbol: '$', summary: 'Actual savings', points },
                context
            )
        ).toEqual({
            headers: ['Month', 'Savings'],
            mutedHeader: null,
            overall: null,
            rows: [row('May 2026', '-€50.00'), row('June 2026 (month to date)', '€20.00')],
            total: null
        });
    });

    it('labels every month alike and keeps months without income', () => {
        expect(buildMonths(true)).toMatchObject({
            headers: ['Month', 'Expenses', 'Income'],
            rows: [row('month 2026-05', '€300', '€0'), row('month 2026-06', '€120', '€500')]
        });
    });

    it('leaves income out of a filtered spending trend', () => {
        const { headers, rows } = buildMonths(false);

        expect(headers).toEqual(['Month', 'Expenses']);
        expect(rows.map(row => row.values)).toEqual([['€300'], ['€120']]);
    });

    it('separates the overall budget from its categories and ends with the rest', () => {
        const rows = [
            { title: 'Household', amount: 820, limit: 1000 },
            { title: 'Groceries', amount: 510, limit: 500 },
            { title: 'Transport', amount: 100, limit: 100 }
        ];

        expect(buildAmounts(FinanceChatToolEnum.BUDGET_STATUS, { rows, other: { title: 'Other', amount: 210, limit: 400 } })).toEqual({
            headers: ['Budget', 'Spent', 'Limit'],
            mutedHeader: 'Limit',
            overall: row('Overall budget', '€820', '€1000'),
            rows: [
                { title: 'Groceries', values: ['€510', '€500'], overLimit: '€10 over limit' },
                row('Transport', '€100', '€100'),
                row('Other', '€210', '€400')
            ],
            total: null
        });
    });

    it('shows the overall budget when only the rest has a limit', () => {
        const rows = [{ title: 'Household', amount: 1100, limit: 1000 }];
        const other = { title: 'Other', amount: 1100, limit: 900 };

        expect(buildAmounts(FinanceChatToolEnum.BUDGET_STATUS, { rows, other })).toMatchObject({
            overall: { title: 'Overall budget', values: ['€1100', '€1000'], overLimit: '€100 over limit' },
            rows: [{ title: 'Other', values: ['€1100', '€900'], overLimit: '€200 over limit' }]
        });
    });

    it('keeps the name of a budget or category that stands alone', () => {
        const rows = [{ title: 'Household', amount: 800, limit: 1000 }];

        expect(buildAmounts(FinanceChatToolEnum.BUDGET_STATUS, { rows })).toMatchObject({
            overall: null,
            rows: [row('Household', '€800', '€1000')]
        });
    });

    it('gives upcoming payments a muted date column', () => {
        const rent = { title: 'Rent', amount: 900, limit: null, dueDate: new Date(2026, 5, 20) };

        expect(buildAmounts(FinanceChatToolEnum.RECURRING_CHARGES, { rows: [rent] })).toMatchObject({
            headers: ['Name', 'Date', 'Amount'],
            mutedHeader: 'Date',
            rows: [row('Rent', 'day 20', '€900')]
        });
    });

    it('shows the verified spending total only below several rows', () => {
        const rows = Array.from({ length: 20 }, (_, index) => ({ title: `Group ${index}`, amount: index, limit: null }));
        const table = buildAmounts(FinanceChatToolEnum.SPENDING_SUMMARY, { rows, total: 190 });

        expect(table.rows).toHaveLength(20);
        expect(table.total).toEqual(row('Total', '€190'));
        expect(buildAmounts(FinanceChatToolEnum.SPENDING_SUMMARY, { rows }).total).toBeNull();
        expect(buildAmounts(FinanceChatToolEnum.SPENDING_SUMMARY, { rows: rows.slice(0, 1), total: 0 }).total).toBeNull();
    });

    it.each([
        { groupBy: FinanceGroupByEnum.CATEGORY, header: 'Category' },
        { groupBy: FinanceGroupByEnum.MERCHANT, header: 'Merchant' }
    ])('names the first column after the $groupBy grouping', ({ groupBy, header }) => {
        const spendingScope = {
            monthStart: '2026-06-01',
            kind: SpendingKindEnum.EXPENSE,
            groupBy,
            filter: null,
            categoryId: null,
            tagId: null,
            accountId: null
        };
        const visual = { kind: FinanceChatVisualKindEnum.AMOUNTS, symbol: '€', rows: [{ title: 'Food', amount: 5, limit: null }] } as const;

        expect(buildFinanceChatTable({ tool: FinanceChatToolEnum.SPENDING_SUMMARY, spendingScope }, visual, context).headers).toEqual([
            header,
            'Amount'
        ]);
        expect(buildFinanceChatTable({ tool: FinanceChatToolEnum.SPENDING_SUMMARY }, visual, context).headers).toEqual(['Name', 'Amount']);
    });
});
