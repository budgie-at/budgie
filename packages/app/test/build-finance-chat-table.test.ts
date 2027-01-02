import { describe, expect, it, vi } from 'bun:test';
import { createHash } from 'node:crypto';

import { SpendingKindEnum } from '@budgie/contracts';
import { FinanceChatToolEnum, FinanceChatVisualKindEnum, FinanceGroupByEnum } from '@budgie/finance-chat';
import { setupI18n } from '@lingui/core';

vi.mock('@lingui/core/macro', () => {
    const placeholderNames: Record<string, string> = {
        ' over limit': 'formattedDifference',
        'Total for all ': 'rowCount',
        'Total due for all ': 'rowCount'
    };

    return {
        msg: (strings: TemplateStringsArray, ...values: readonly unknown[]) => {
            const placeholder = placeholderNames[strings.find(part => part.length > 0) ?? ''] ?? '0';
            const message = strings.reduce(
                (result, part, index) => `${result}${part}${index < values.length ? `{${placeholder}}` : ''}`,
                ''
            );
            const id = createHash('sha256').update(`${message}\u001F`).digest('base64url').slice(0, 6);

            return { id, message, ...(values.length > 0 && { values: { [placeholder]: values[0] } }) };
        }
    };
});

import { buildFinanceChatTable } from '../src/finance-chat/utils/build-finance-chat-table.util';
import { messages as deMessages } from '../src/i18n/locales/de/messages';
import { messages as enMessages } from '../src/i18n/locales/en/messages';
import { messages as esMessages } from '../src/i18n/locales/es/messages';
import { messages as frMessages } from '../src/i18n/locales/fr/messages';
import { messages as ukMessages } from '../src/i18n/locales/uk/messages';

import type { FinanceChatTableContextInterface } from '../src/finance-chat/interface/finance-chat-table-context.interface';
import type { FinanceChatVisual } from '@budgie/finance-chat';
import type { MessageDescriptor } from '@lingui/core';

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
        { tool: FinanceChatToolEnum.SPENDING_TREND, resolvedNames: [] },
        { kind: FinanceChatVisualKindEnum.MONTHS, symbol: '€', months, average: 300, showIncome },
        context
    );
const buildAmounts = (
    tool: FinanceChatToolEnum,
    visual: Omit<Extract<FinanceChatVisual, { readonly kind: FinanceChatVisualKindEnum.AMOUNTS }>, 'kind' | 'symbol'>,
    resolvedNames: readonly string[] = []
) => buildFinanceChatTable({ tool, resolvedNames }, { kind: FinanceChatVisualKindEnum.AMOUNTS, symbol: '€', ...visual }, context);
const row = (title: string, ...values: readonly string[]) => ({ title, values, overLimit: null });

describe('buildFinanceChatTable', () => {
    it('keeps the stored savings labels and amounts unchanged', () => {
        const points = [
            { date: '2026-05-01', amount: -50_000_000, label: 'May 2026', formatted: '-€50.00', partial: false },
            { date: '2026-06-01', amount: 20_000_000, label: 'June 2026 (month to date)', formatted: '€20.00', partial: true }
        ];

        expect(
            buildFinanceChatTable(
                { tool: FinanceChatToolEnum.SPENDING_TREND, resolvedNames: [] },
                { kind: FinanceChatVisualKindEnum.SAVINGS, symbol: '$', summary: 'Actual savings', points },
                context
            )
        ).toEqual({
            headers: ['Month', 'Savings'],
            mutedHeader: null,
            overall: null,
            rows: [row('May 2026', '-€50.00'), row('June 2026 (month to date)', '€20.00')],
            total: null,
            collapsedTotal: null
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
            headers: ['Category', 'Spent', 'Limit'],
            mutedHeader: 'Limit',
            overall: row('Overall budget', '€820', '€1000'),
            rows: [
                { title: 'Groceries', values: ['€510', '€500'], overLimit: '€10 over limit' },
                row('Transport', '€100', '€100'),
                row('Other', '€210', '€400')
            ],
            total: null,
            collapsedTotal: null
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

        expect(buildAmounts(FinanceChatToolEnum.BUDGET_STATUS, { rows }, ['Household'])).toMatchObject({
            headers: ['Budget', 'Spent', 'Limit'],
            overall: null,
            rows: [row('Household', '€800', '€1000')]
        });
        expect(buildAmounts(FinanceChatToolEnum.BUDGET_STATUS, { rows }, ['Household', 'Groceries']).headers[0]).toBe('Category');
    });

    it('gives upcoming payments a muted date column', () => {
        const rent = { title: 'Rent', amount: 900, limit: null, dueDate: new Date(2026, 5, 20) };

        expect(buildAmounts(FinanceChatToolEnum.RECURRING_CHARGES, { rows: [rent] })).toMatchObject({
            headers: ['Name', 'Date', 'Amount'],
            mutedHeader: 'Date',
            rows: [row('Rent', 'day 20', '€900')],
            total: null
        });
    });

    it('adds the verified total due below several payments and leaves its date blank', () => {
        const rows = [
            { title: 'Rent', amount: 900, limit: null, dueDate: new Date(2026, 5, 20) },
            { title: 'Gym', amount: 30, limit: null, dueDate: new Date(2026, 5, 21) }
        ];

        expect(buildAmounts(FinanceChatToolEnum.RECURRING_CHARGES, { rows, total: 930 })).toMatchObject({
            total: row('Total due', '', '€930'),
            collapsedTotal: row('Total due for all 2', '', '€930')
        });
        expect(buildAmounts(FinanceChatToolEnum.RECURRING_CHARGES, { rows }).total).toBeNull();
        expect(buildAmounts(FinanceChatToolEnum.RECURRING_CHARGES, { rows: rows.slice(0, 1), total: 900 }).total).toBeNull();
    });

    it.each([FinanceChatToolEnum.COMPARE_PERIODS, FinanceChatToolEnum.SPENDING_SUMMARY])(
        'prints the verified %s amounts unchanged and adds no total',
        tool => {
            const rows = [
                { title: 'Actual savings', amount: 100, formatted: '€0.10', limit: null },
                { title: 'Change in savings', amount: 20, formatted: '+€0.02', limit: null },
                { title: 'Additional savings', amount: 5, limit: null }
            ];

            expect(buildAmounts(tool, { rows, tableSummary: 'Savings', total: 125 })).toEqual({
                headers: ['Details', 'Amount'],
                mutedHeader: null,
                overall: null,
                rows: [row('Actual savings', '€0.10'), row('Change in savings', '+€0.02'), row('Additional savings', '€5')],
                total: null,
                collapsedTotal: null
            });
        }
    );

    it('shows the verified spending total only below several rows', () => {
        const rows = Array.from({ length: 20 }, (_, index) => ({ title: `Group ${index}`, amount: index, limit: null }));
        const table = buildAmounts(FinanceChatToolEnum.SPENDING_SUMMARY, { rows, total: 190 });

        expect(table.rows).toHaveLength(20);
        expect(table.total).toEqual(row('Total', '€190'));
        expect(table.collapsedTotal).toEqual(row('Total for all 20', '€190'));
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
        const source = { tool: FinanceChatToolEnum.SPENDING_SUMMARY, resolvedNames: [] };
        const visual = { kind: FinanceChatVisualKindEnum.AMOUNTS, symbol: '€', rows: [{ title: 'Food', amount: 5, limit: null }] } as const;

        expect(buildFinanceChatTable({ ...source, spendingScope }, visual, context).headers).toEqual([header, 'Amount']);
        expect(buildFinanceChatTable(source, visual, context).headers).toEqual(['Name', 'Amount']);
    });

    it.each([
        {
            language: 'en',
            messages: enMessages,
            category: 'Category',
            total: 'Total for all 13',
            due: 'Total due',
            allDue: 'Total due for all 13'
        },
        {
            language: 'uk',
            messages: ukMessages,
            category: 'Категорія',
            total: 'Загалом, усі 13',
            due: 'Усього до сплати',
            allDue: 'Усього до сплати, усі 13'
        },
        {
            language: 'de',
            messages: deMessages,
            category: 'Kategorie',
            total: 'Gesamt, alle 13',
            due: 'Insgesamt fällig',
            allDue: 'Insgesamt fällig, alle 13'
        },
        {
            language: 'fr',
            messages: frMessages,
            category: 'Catégorie',
            total: 'Total des 13',
            due: 'Total à payer',
            allDue: 'Total à payer pour les 13'
        },
        {
            language: 'es',
            messages: esMessages,
            category: 'Categoría',
            total: 'Total de 13',
            due: 'Total a pagar',
            allDue: 'Total a pagar por 13'
        }
    ])('translates the column and total labels to $language', ({ language, messages, category, total, due, allDue }) => {
        const i18n = setupI18n({ locale: language, messages: { [language]: messages } });
        const localizedContext = { ...context, translate: (descriptor: MessageDescriptor) => i18n._(descriptor) };
        const rows = Array.from({ length: 13 }, (_, index) => ({ title: `Group ${index}`, amount: 1, limit: null }));
        const visual = { kind: FinanceChatVisualKindEnum.AMOUNTS, symbol: '€', rows, total: 13 } as const;
        const build = (tool: FinanceChatToolEnum) => buildFinanceChatTable({ tool, resolvedNames: [] }, visual, localizedContext);

        expect(build(FinanceChatToolEnum.BUDGET_STATUS).headers[0]).toBe(category);
        expect(build(FinanceChatToolEnum.SPENDING_SUMMARY).collapsedTotal?.title).toBe(total);
        expect(build(FinanceChatToolEnum.RECURRING_CHARGES)).toMatchObject({ total: { title: due }, collapsedTotal: { title: allDue } });
    });
});
