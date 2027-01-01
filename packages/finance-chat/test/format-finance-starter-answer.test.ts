import { describe, expect, it } from 'bun:test';

import { BudgetPaceStatusEnum } from '@budgie/budget';
import { LanguageEnum } from '@budgie/contracts';

import { FinanceChatToolEnum } from '../src/engine/enum/finance-chat-tool.enum';
import { FINANCE_TOOL_NOTE } from '../src/tool/constant/finance-tool-text.constant';
import { formatFinanceStarterAnswer } from '../src/tool/utils/format-finance-starter-answer.util';

import { makeResult } from './harness/finance-tool-fixture';

describe('finance starter answers', () => {
    it.each(Object.values(LanguageEnum))('uses only the first category, first scheduled payment and computed averages in %s', language => {
        const category = formatFinanceStarterAnswer(
            FinanceChatToolEnum.SPENDING_SUMMARY,
            makeResult({
                summary: [{ key: 'total', value: '€69.90' }, { key: 'top_category_share', value: '71%' }],
                rows: [
                    [{ key: 'name', value: 'Transport' }, { key: 'amount', value: '€49.90' }],
                    [{ key: 'name', value: 'Food' }, { key: 'amount', value: '€20.00' }]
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
                    { key: 'name', value: 'Internet' },
                    { key: 'due', value: '2026-06-20' },
                    { key: 'name', value: 'Gym' }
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
        expect(category).toContain('€49.90');
        expect(category).toContain('€69.90');
        expect(category).toContain('71%');
        expect(category).not.toContain('Food');
        expect(bills).toContain('2');
        expect(bills).toContain('Internet');
        expect(bills).toContain('18');
        expect(bills).toContain('€120.00');
        expect(bills).not.toContain('€10.00');
        expect(bills).not.toContain('Gym');
        expect(trend).toContain('€49.38');
        expect(trend).toContain(new Intl.DateTimeFormat(language, { month: 'long' }).format(new Date(2026, 2, 1)));
        expect(trend).toContain('€10.00');
        expect(trend).toContain('€42.19');
    });

    it.each([
        { left: '€10.00', text: 'You have €10.00 left through June 30.' },
        { left: '-€8.00', text: 'You’re €8.00 short through June 30.' }
    ])('explains a budget remainder of $left through the inclusive end date', ({ left, text }) => {
        const result = makeResult({
            budgetPace: BudgetPaceStatusEnum.TOO_EARLY,
            summary: [{ key: 'limit', value: '€100.00' }, { key: 'spent', value: '€90.00' }, { key: 'left', value: left }],
            periods: [{ from: new Date(2026, 5, 1), to: new Date(2026, 5, 30) }]
        });
        const answer = formatFinanceStarterAnswer(FinanceChatToolEnum.BUDGET_STATUS, result, LanguageEnum.EN);

        expect(answer).toContain(text);
        expect(answer).not.toContain('bills');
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
