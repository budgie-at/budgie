import { describe, expect, it } from 'bun:test';

import { BudgetPaceStatusEnum } from '@budgie/budget';
import { LanguageEnum } from '@budgie/contracts';

import { FinanceChatToolEnum } from '../src/engine/enum/finance-chat-tool.enum';
import { FINANCE_TOOL_NOTE } from '../src/tool/constant/finance-tool-text.constant';
import { UNVALUED_ACCOUNTS_RESULT } from '../src/tool/constant/unvalued-accounts-result.constant';
import { formatFinanceStarterAnswer } from '../src/tool/utils/format-finance-starter-answer.util';

import { makeResult } from './harness/finance-tool-fixture';

const localized = (language: LanguageEnum, amount: number) =>
    new Intl.NumberFormat(language, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(amount);

const wording = {
    [LanguageEnum.EN]: {
        category: 'of your €69.90 in spending',
        trend: /The average for those months was €42\.19\./u,
        shortfall: 'your budget would fall short by'
    },
    [LanguageEnum.UK]: {
        category: 'від загальної суми витрат',
        trend: /Найбільші витрати за повний місяць/u,
        shortfall: 'у бюджеті бракуватиме'
    },
    [LanguageEnum.DE]: {
        category: 'deiner Gesamtausgaben',
        trend: /abgeschlossenen Monaten.*am höchsten/u,
        shortfall: 'Rücklagen von $399,66 würden im Budget $1.806,73 fehlen'
    },
    [LanguageEnum.FR]: {
        category: 'de vos dépenses totales',
        trend: /Sur les mois complets/u,
        shortfall: 'il manquerait'
    },
    [LanguageEnum.ES]: {
        category: 'del gasto total',
        trend: /Entre los meses completos/u,
        shortfall: 'faltarían'
    }
} satisfies Record<LanguageEnum, { readonly category: string; readonly trend: RegExp; readonly shortfall: string }>;

describe('finance starter answers', () => {
    it.each(Object.values(LanguageEnum))('uses only the first category, first scheduled payment and computed averages in %s', language => {
        const category = formatFinanceStarterAnswer(
            FinanceChatToolEnum.SPENDING_SUMMARY,
            makeResult({
                topCategoryShare: 49.9 / 69.9,
                summary: [{ key: 'total', value: '€69.90' }],
                rows: [
                    [
                        { key: 'name', value: 'Transport' },
                        { key: 'amount', value: '€49.90' }
                    ],
                    [
                        { key: 'name', value: 'Food' },
                        { key: 'amount', value: '€20.00' }
                    ]
                ]
            }),
            language
        );
        const bills = formatFinanceStarterAnswer(
            FinanceChatToolEnum.RECURRING_CHARGES,
            makeResult({
                summary: [
                    { key: 'monthly_total', value: '€10.00' },
                    { key: 'due_count_next_14_days', value: '2' },
                    { key: 'due_total', value: '€120.00' },
                    { key: 'due', value: '2026-06-18' },
                    { key: 'name', value: 'Internet' }
                ],
                rows: [
                    [
                        { key: 'name', value: 'Gym' },
                        { key: 'per_month', value: '€10.00' }
                    ]
                ]
            }),
            language
        );
        const trend = formatFinanceStarterAnswer(
            FinanceChatToolEnum.SPENDING_TREND,
            makeResult({
                summary: [
                    { key: 'average_spent_per_month', value: '€42.19' },
                    { key: 'peak_month', value: '2026-03' },
                    { key: 'peak_spent', value: '€49.38' }
                ],
                rows: [[{ key: 'spent', value: '€10.00' }], [{ key: 'spent', value: '€35.00' }], [{ key: 'spent', value: '€49.38' }]]
            }),
            language
        );

        expect(category).toContain('Transport');
        expect(category).toContain(`€${localized(language, 49.9)}`);
        expect(category).toContain(`€${localized(language, 69.9)}`);
        expect(category).toContain(new Intl.NumberFormat(language, { style: 'percent' }).format(0.71));
        expect(category).not.toContain('Food');

        expect(category).toContain(wording[language].category);
        expect(trend).toMatch(wording[language].trend);
        expect(bills).toContain('2');
        expect(bills).toContain('Internet');
        expect(bills).toContain('18');
        expect(bills).toContain(`€${localized(language, 120.0)}`);
        expect(bills).not.toContain(`€${localized(language, 10.0)}`);
        expect(bills).not.toContain('Gym');
        expect(trend).toContain(`€${localized(language, 49.38)}`);
        expect(trend).toContain(new Intl.DateTimeFormat(language, { month: 'long' }).format(new Date(2026, 2, 1)));
        expect(trend).toContain(`€${localized(language, 10.0)}`);
        expect(trend).toContain(`€${localized(language, 42.19)}`);
    });

    it('describes a single upcoming bill in Ukrainian without introducing it as the first of several', () => {
        const result = makeResult({
            summary: [
                { key: 'due_count_next_14_days', value: '1' },
                { key: 'due_total', value: '€24.00' },
                { key: 'due', value: '2026-06-25' },
                { key: 'name', value: 'Netflix' }
            ]
        });

        expect(formatFinanceStarterAnswer(FinanceChatToolEnum.RECURRING_CHARGES, result, LanguageEnum.UK)).toBe(
            'У найближчі 14 днів очікується один регулярний платіж — €24,00 за Netflix 25 червня.'
        );
    });

    it.each([
        { spent: '€90.00', status: BudgetPaceStatusEnum.TOO_EARLY, left: '€10.00', text: 'You have €10.00 left through June 30.' },
        { spent: '€108.00', status: BudgetPaceStatusEnum.OVER, left: '-€8.00', text: 'You’re €8.00 over budget through June 30.' }
    ])('explains a budget remainder of $left through the inclusive end date', ({ spent, status, left, text }) => {
        const result = makeResult({
            budgetPace: status,
            summary: [
                { key: 'limit', value: '€100.00' },
                { key: 'spent', value: spent },
                { key: 'left', value: left }
            ],
            periods: [{ from: new Date(2026, 5, 1), to: new Date(2026, 5, 30) }]
        });
        const answer = formatFinanceStarterAnswer(FinanceChatToolEnum.BUDGET_STATUS, result, LanguageEnum.EN);

        expect(answer).toContain(text);
        expect(answer).not.toContain('bills');
    });

    it.each(Object.values(LanguageEnum))('explains a shortfall from bills and reserves without a reassuring forecast in %s', language => {
        const result = makeResult({
            budgetPace: BudgetPaceStatusEnum.ON_TRACK,
            summary: [
                { key: 'limit', value: '$2,200.00' },
                { key: 'spent', value: '$1,607.07' },
                { key: 'upcoming', value: '$2,000.00' },
                { key: 'reserved', value: '$399.66' },
                { key: 'left', value: '-$1,806.73' }
            ],
            periods: [{ from: new Date(2027, 0, 1), to: new Date(2027, 0, 31) }]
        });
        const answer = formatFinanceStarterAnswer(FinanceChatToolEnum.BUDGET_STATUS, result, language);
        const early = formatFinanceStarterAnswer(
            FinanceChatToolEnum.BUDGET_STATUS,
            { ...result, budgetPace: BudgetPaceStatusEnum.TOO_EARLY },
            language
        );

        expect(answer).toEqual(early);
        expect(answer?.indexOf(localized(language, 1806.73))).toBeLessThan(answer?.indexOf(localized(language, 1607.07)) ?? 0);
        expect(answer).toContain(`$${localized(language, 2200.0)}`);
        expect(answer).toContain(`$${localized(language, 1607.07)}`);
        expect(answer).toContain(`$${localized(language, 2000.0)}`);
        expect(answer).toContain(`$${localized(language, 399.66)}`);
        expect(answer).toContain(`$${localized(language, 1806.73)}`);
        expect(answer).toContain('31');

        expect(answer).toContain(wording[language].shortfall);
    });

    it('dates the projected German overage only when the period end is known', () => {
        const result = makeResult({
            budgetPace: BudgetPaceStatusEnum.TOO_EARLY,
            summary: [
                { key: 'limit', value: '€2,200.00' },
                { key: 'spent', value: '€1,658.50' },
                { key: 'upcoming', value: '€2,207.68' },
                { key: 'left', value: '-€1,666.18' }
            ]
        });
        const periods = [{ from: new Date(2027, 0, 1), to: new Date(2027, 0, 31) }];

        expect(formatFinanceStarterAnswer(FinanceChatToolEnum.BUDGET_STATUS, { ...result, periods }, LanguageEnum.DE)).toContain(
            'Mit erwarteten Zahlungen von €2.207,68 lägst du am 31. Januar €1.666,18 über dem Budget.'
        );
        expect(formatFinanceStarterAnswer(FinanceChatToolEnum.BUDGET_STATUS, result, LanguageEnum.DE)).toContain(
            'Mit erwarteten Zahlungen von €2.207,68 lägst du €1.666,18 über dem Budget.'
        );
    });

    it.each([
        { key: 'upcoming', text: 'With €7.00 in expected bills, you have €3.00 left.' },
        { key: 'reserved', text: 'With €7.00 set aside, you have €3.00 left.' }
    ])('names only the reported $key deduction', ({ key, text }) => {
        const result = makeResult({
            budgetPace: BudgetPaceStatusEnum.ON_TRACK,
            summary: [
                { key: 'limit', value: '€100.00' },
                { key: 'spent', value: '€90.00' },
                { key, value: '€7.00' },
                { key: 'left', value: '€3.00' }
            ]
        });

        expect(formatFinanceStarterAnswer(FinanceChatToolEnum.BUDGET_STATUS, result, LanguageEnum.EN)).toContain(text);
    });

    it.each([
        { topCategoryShare: 0.0002, displayed: '<0,1' },
        { topCategoryShare: 0.056, displayed: '5,6' },
        { topCategoryShare: 0.996, displayed: '99,6' },
        { topCategoryShare: 0.9998, displayed: '>99,9' },
        { topCategoryShare: 1, displayed: '100' }
    ])('localizes a share of $topCategoryShare without rounding a partial share to 100%', ({ topCategoryShare, displayed }) => {
        const amount = (topCategoryShare * 100).toFixed(2);
        const result = makeResult({
            topCategoryShare,
            summary: [{ key: 'total', value: '€100.00' }],
            rows: [
                [
                    { key: 'name', value: 'Food' },
                    { key: 'amount', value: `€${amount}` }
                ]
            ]
        });

        expect(formatFinanceStarterAnswer(FinanceChatToolEnum.SPENDING_SUMMARY, result, LanguageEnum.DE)).toContain(
            `Das sind ${displayed}\u00A0%`
        );
    });

    it('localizes known money fields without translating symbols, labels or the original evidence', () => {
        const result = makeResult({
            summary: [{ key: 'total', value: '$1,750.00' }],
            rows: [
                [
                    { key: 'amount', value: '$1,650.50' },
                    { key: 'name', value: 'Studio 1,000.00' }
                ]
            ]
        });
        const answer = formatFinanceStarterAnswer(FinanceChatToolEnum.SPENDING_SUMMARY, result, LanguageEnum.DE);

        expect(answer).toContain('$1.650,50');
        expect(answer).toContain('$1.750,00');
        expect(answer).toContain('Studio 1,000.00');
        expect(result.summary[0].value).toBe('$1,750.00');
    });

    it('uses formal French and keeps the precision of quantities with a trailing symbol', () => {
        const spending = makeResult({
            topCategoryShare: 0.5,
            summary: [{ key: 'total', value: '0.012340 BTC' }],
            rows: [
                [
                    { key: 'name', value: 'Voyages' },
                    { key: 'amount', value: '0.006170 BTC' }
                ]
            ]
        });
        const budget = makeResult({
            budgetPace: BudgetPaceStatusEnum.ON_TRACK,
            summary: [
                { key: 'limit', value: '€100' },
                { key: 'spent', value: '€90' },
                { key: 'left', value: '€10' }
            ]
        });
        const category = formatFinanceStarterAnswer(FinanceChatToolEnum.SPENDING_SUMMARY, spending, LanguageEnum.FR);
        const status = formatFinanceStarterAnswer(FinanceChatToolEnum.BUDGET_STATUS, budget, LanguageEnum.FR);

        expect(category).toContain('0,006170 BTC');
        expect(category).toContain('vos dépenses totales de 0,012340 BTC');
        expect(status).toContain('Vous restez dans votre budget');
        expect(status).toContain('Vous avez dépensé €90 sur €100. Il vous reste €10.');
    });

    it.each([
        FinanceChatToolEnum.SPENDING_SUMMARY,
        FinanceChatToolEnum.SPENDING_TREND,
        FinanceChatToolEnum.BUDGET_STATUS,
        FinanceChatToolEnum.RECURRING_CHARGES
    ])('prioritizes missing rates over partial starter data for %s', tool => {
        const result = makeResult({
            note: UNVALUED_ACCOUNTS_RESULT.note,
            budgetPace: BudgetPaceStatusEnum.ON_TRACK,
            summary: [
                { key: 'limit', value: '€100' },
                { key: 'spent', value: '€90' },
                { key: 'left', value: '€10' },
                { key: 'total', value: '€90' },
                { key: 'due_count_next_14_days', value: '0' }
            ],
            rows: [
                [
                    { key: 'name', value: 'Café' },
                    { key: 'amount', value: '€90' },
                    { key: 'spent', value: '€90' }
                ]
            ]
        });

        expect(formatFinanceStarterAnswer(tool, result, LanguageEnum.FR)).toBe('Taux manquants.');
    });

    it('does not imply an average when only the current month is available', () => {
        const result = makeResult({ summary: [], rows: [[{ key: 'spent', value: '€20.00' }]] });

        expect(formatFinanceStarterAnswer(FinanceChatToolEnum.SPENDING_TREND, result, LanguageEnum.EN)).toBe(
            '€20.00 is recorded for this month.'
        );
    });

    it('distinguishes no data from an incomplete result', () => {
        const empty = makeResult({ summary: [], note: FINANCE_TOOL_NOTE.NO_DATA });
        const noBills = makeResult({ summary: [{ key: 'due_count_next_14_days', value: '0' }] });

        expect(formatFinanceStarterAnswer(FinanceChatToolEnum.SPENDING_SUMMARY, empty, LanguageEnum.EN)).toContain('no spending');
        expect(formatFinanceStarterAnswer(FinanceChatToolEnum.SPENDING_TREND, empty, LanguageEnum.EN)).toContain('No transactions');
        expect(formatFinanceStarterAnswer(FinanceChatToolEnum.RECURRING_CHARGES, noBills, LanguageEnum.EN)).toContain('No recurring bills');

        for (const tool of Object.values(FinanceChatToolEnum)) {
            expect(formatFinanceStarterAnswer(tool, makeResult(), LanguageEnum.EN)).toBeNull();
        }
    });
});
