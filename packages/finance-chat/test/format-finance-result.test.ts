import { describe, expect, it } from 'bun:test';

import { BudgetPaceStatusEnum } from '@budgie/budget';
import { LanguageEnum } from '@budgie/contracts';

import { FinanceChatToolEnum } from '../src/engine/enum/finance-chat-tool.enum';
import { FINANCE_TOOL_ACCOUNT_FLAG, FINANCE_TOOL_NOTE } from '../src/tool/constant/finance-tool-text.constant';
import { UNVALUED_ACCOUNTS_RESULT } from '../src/tool/constant/unvalued-accounts-result.constant';
import { FinanceGroupByEnum } from '../src/tool/enum/finance-group-by.enum';
import { formatFinanceResult } from '../src/tool/utils/format-finance-result.util';

import { makeResult } from './harness/finance-tool-fixture';

const fields = (values: Readonly<Record<string, string>>) => Object.entries(values).map(([key, value]) => ({ key, value }));
const goal = { target: '€10,000.00', saved_now: '€6,500.00', missing: '€3,500.00' };
const timing = { saved_per_month: '€300.00', months_needed: '12', reached_in: '2027-06' };

describe('finance tool answers', () => {
    it.each([
        { language: LanguageEnum.EN, priceLabel: 'Price', before: 'Before bills', spending: 'Spending' },
        { language: LanguageEnum.UK, priceLabel: 'Ціна', before: 'До сплати рахунків', spending: 'Витрати' },
        { language: LanguageEnum.DE, priceLabel: 'Preis', before: 'Vor Abzug der Rechnungen', spending: 'Ausgaben' },
        { language: LanguageEnum.FR, priceLabel: 'Prix', before: 'Avant les factures', spending: 'Dépenses' },
        { language: LanguageEnum.ES, priceLabel: 'Precio', before: 'Antes de pagar facturas', spending: 'Gastos' }
    ])('localizes coverage and filtered spending in $language without translating names', ({ language, priceLabel, before, spending }) => {
        const price = makeResult({
            summary: fields({ price: '€800.00', in_bank_and_cash: '€2,500.00', in_savings: '€6,500.00', bank_and_cash_after: '€1,700.00' })
        });
        const coverage = formatFinanceResult(price, FinanceChatToolEnum.MONEY_CHECK, language, { price: 999 });
        const amounts = new Intl.NumberFormat(language, { minimumFractionDigits: 2 });
        const dates = new Intl.DateTimeFormat(language, { month: 'long', day: 'numeric', year: 'numeric' });

        expect(coverage).toContain(`${priceLabel} €${amounts.format(800)}\n${before} · `);
        expect(coverage).toContain(amounts.format(2500));
        expect(coverage).toContain(amounts.format(6500));
        expect(coverage).toContain(amounts.format(1700));
        expect(coverage).not.toMatch(/999|yes, from|buy|budget/iu);

        const filtered = makeResult({
            resolvedNames: ['Studio 2026'],
            periods: [{ from: new Date(2026, 4, 1), to: new Date(2026, 4, 31) }],
            summary: fields({ kind: 'expense', total: '€270.00' }),
            rows: [fields({ name: 'Studio 2026', amount: '€270.00' })]
        });
        const answer = formatFinanceResult(filtered, FinanceChatToolEnum.SPENDING_SUMMARY, language);

        expect(answer).toContain('Studio 2026');
        expect(answer).toContain(spending);
        expect(answer).toContain('270');
        expect(answer).toContain(`${dates.format(new Date(2026, 4, 1))} – ${dates.format(new Date(2026, 4, 31))}`);
        expect(answer).not.toContain('2026-05');
        expect(answer).not.toContain('this month');
    });

    it('labels grouped income and keeps merchant totals separate from individual purchases', () => {
        const grouped = makeResult({
            summary: fields({ kind: 'income', total: '€220.00' }),
            rows: [fields({ name: '7-Eleven', amount: '€200.00' }), fields({ name: 'B2B', amount: '€20.00' })]
        });
        const answer = formatFinanceResult(grouped, FinanceChatToolEnum.SPENDING_SUMMARY, LanguageEnum.EN, {
            groupBy: FinanceGroupByEnum.MERCHANT
        });

        expect(answer).toContain('Income · €220.00');
        expect(answer).toContain('By merchant');
        expect(answer).toContain('7-Eleven · €200.00');
        expect(answer).not.toMatch(/category|purchase|spending/iu);
    });

    it('states the verified merchant and total once for a single exact match', () => {
        const result = makeResult({
            summary: fields({ total: '€100', group_by: FinanceGroupByEnum.MERCHANT }),
            rows: [fields({ name: 'Cafe East', amount: '€100' })],
            resolvedNames: ['Cafe East']
        });

        expect(
            formatFinanceResult(result, FinanceChatToolEnum.SPENDING_SUMMARY, LanguageEnum.EN, { groupBy: FinanceGroupByEnum.MERCHANT })
        ).toBe('Cafe East\nSpending · €100');
    });

    it('labels multiple merchant matches by the actual grouping even when the request asked for categories', () => {
        const result = makeResult({
            summary: fields({ total: '€100', group_by: FinanceGroupByEnum.MERCHANT }),
            rows: [fields({ name: 'Cafe East', amount: '€75' }), fields({ name: 'Cafe West', amount: '€25' })]
        });
        const answer = formatFinanceResult(result, FinanceChatToolEnum.SPENDING_SUMMARY, LanguageEnum.EN, {
            groupBy: FinanceGroupByEnum.CATEGORY
        });

        expect(answer).toContain('By merchant\nCafe East · €75\nCafe West · €25');
        expect(answer).not.toContain('By category');
    });

    it('pairs each comparison amount with the actual matched dates and signs the category changes', () => {
        const result = makeResult({
            summary: fields({
                kind: 'expense',
                current: '€300',
                previous: '€200',
                change: '€100 more than previous',
                change_percent: '+50%'
            }),
            rows: [fields({ category: 'Route 66', change: '€20 less than previous' })],
            periods: [
                { from: new Date(2026, 5, 1), to: new Date(2026, 5, 15) },
                { from: new Date(2026, 4, 1), to: new Date(2026, 4, 15) }
            ]
        });
        const answer = formatFinanceResult(result, FinanceChatToolEnum.COMPARE_PERIODS, LanguageEnum.FR);

        expect(answer).toContain('Dépenses · +€100 · +50%');
        expect(answer).toContain('1 juin 2026 – 15 juin 2026 · €300');
        expect(answer).toContain('1 mai 2026 – 15 mai 2026 · €200');
        expect(answer).toContain('Principales variations');
        expect(answer).toContain('Route 66 −€20');
        expect(answer).not.toContain('previous');
    });

    it.each([
        [LanguageEnum.EN, 'Largest purchase after refunds'],
        [LanguageEnum.DE, 'Größter Einkauf nach Abzug von Erstattungen'],
        [LanguageEnum.UK, 'Найбільша покупка після вирахування повернень'],
        [LanguageEnum.FR, 'Plus gros achat, remboursements déduits'],
        [LanguageEnum.ES, 'Mayor compra tras descontar los reembolsos']
    ] as const)('labels a largest purchase only when requested in %s', (language, heading) => {
        const result = makeResult({
            summary: [],
            rows: [fields({ title: 'Market', date: '2026-03-16', type: 'expense', amount: '€40' })]
        });
        const answer = formatFinanceResult(result, FinanceChatToolEnum.FIND_TRANSACTIONS, language, { largest: true });

        expect(answer).toContain(heading);
        expect(answer).toContain('Market');
        expect(answer).toContain('€40');
        expect(formatFinanceResult(result, FinanceChatToolEnum.FIND_TRANSACTIONS, language, { query: 'Market' })).not.toContain(heading);
    });

    it('preserves transaction dates, currencies and income rows without treating a partial page as a total', () => {
        const result = makeResult({
            summary: [],
            periods: [{ from: new Date(2026, 3, 1), to: new Date(2026, 4, 31) }],
            rows: [
                fields({ title: 'Shop 365', date: '2026-05-11', type: 'income', amount: '$20', inBase: '€18' }),
                fields({ title: 'Shop 365', date: '2026-04-11', type: 'expense', amount: '$24', inBase: '€22' })
            ],
            note: FINANCE_TOOL_NOTE.MORE_MATCHES
        });
        const answer = formatFinanceResult(result, FinanceChatToolEnum.FIND_TRANSACTIONS, LanguageEnum.EN);

        expect(answer).toContain('April 1, 2026 – May 31, 2026');
        expect(answer).toContain('May 11, 2026 · Shop 365 · Income · $20 · €18');
        expect(answer).toContain('April 11, 2026 · Shop 365 · Spending · $24 · €22');
        expect(answer).toContain('More matches');
    });

    it('uses the tool’s typed period and renders a single calendar day only once', () => {
        const day = new Date(2026, 11, 31);
        const result = makeResult({
            periods: [{ from: day, to: day }],
            summary: fields({ total: '1,234.50 €' }),
            rows: [fields({ name: '2026-12-31', amount: '1,234.50 €' })]
        });

        expect(formatFinanceResult(result, FinanceChatToolEnum.SPENDING_SUMMARY, LanguageEnum.DE)).toBe(
            'Ausgaben · 1.234,50 € · 31. Dezember 2026\nNach Kategorie\n2026-12-31 · 1.234,50 €'
        );
    });

    it('separates a forecast from money left and the daily amount', () => {
        const result = makeResult({
            budgetPace: BudgetPaceStatusEnum.AHEAD,
            resolvedNames: ['Home 2'],
            summary: fields({ limit: '€500', spent: '€300', left: '€200', projected_over: '€19', can_spend_per_day: '€10' }),
            rows: [
                fields({ category: 'Meals', projected_over: '€25', left: '€5', pace: BudgetPaceStatusEnum.AHEAD }),
                fields({ category: 'Travel', left: '-€8', pace: BudgetPaceStatusEnum.OVER }),
                fields({ category: 'Bills', left: '€15', pace: BudgetPaceStatusEnum.ON_TRACK })
            ]
        });
        const answer = formatFinanceResult(result, FinanceChatToolEnum.BUDGET_STATUS, LanguageEnum.UK);

        expect(answer).toContain('Home 2');
        expect(answer).toContain('перевищити бюджет на €19');
        expect(answer).toContain('€200');
        expect(answer).toContain('На день €10');
        expect(answer).toContain('Meals · Прогноз перевитрати €25');
        expect(answer).toContain('Travel · Ліміт перевищено');
        expect(answer).not.toContain('Bills');
    });

    it('keeps the coming bill separate from the monthly equivalent and flags estimates', () => {
        const result = makeResult({
            summary: fields({ monthly_total: '€2', due_count_next_14_days: '1', due_total: '€24', due: '2026-06-25', name: 'Adobe 2' }),
            rows: [fields({ name: 'Adobe 2', per_month: '€2' })],
            note: FINANCE_TOOL_NOTE.AVERAGED_BILLS
        });
        const answer = formatFinanceResult(result, FinanceChatToolEnum.RECURRING_CHARGES, LanguageEnum.EN);

        expect(answer).toContain('€24 for Adobe 2 on June 25');
        expect(answer).toContain('Monthly bills €2');
        expect(answer).toContain('Includes estimates');
        expect(answer).toContain('Adobe 2 · €2');
    });

    it('reports the valued fortnight separately when only monthly bills lack rates', () => {
        const result = makeResult({
            summary: fields({ due_count_next_14_days: '1', due_total: '€24', due: '2026-06-25', name: 'Adobe' }),
            note: FINANCE_TOOL_NOTE.MISSING_MONTHLY_RATES
        });
        const answer = formatFinanceResult(result, FinanceChatToolEnum.RECURRING_CHARGES, LanguageEnum.FR);

        expect(answer).toContain('Adobe, soit €24 le 25 juin.');
        expect(answer).toContain('Paiements mensuels · Taux manquants.');
    });

    it('keeps unvalued balances and outstanding debt when no complete net worth is available', () => {
        const result = makeResult({
            summary: fields({ in_savings: '€200' }),
            rows: [
                fields({ name: 'Wallet 2026', balance: '0.005 BTC', flags: FINANCE_TOOL_ACCOUNT_FLAG.NOT_VALUED }),
                fields({ name: 'Loan 2', balance: '-€4,000', debt_outstanding: '€4,000' })
            ]
        });
        const answer = formatFinanceResult(result, FinanceChatToolEnum.ACCOUNT_BALANCES, LanguageEnum.DE);

        expect(answer).toContain('Wallet 2026 · 0,005 BTC · Kurs fehlt');
        expect(answer).toContain('Loan 2 · -€4.000 · Offen €4.000');
        expect(answer).toContain('Ersparnisse €200');
        expect(answer).not.toMatch(/Nettovermögen|Krypto|not valued/u);
    });

    it.each([
        { detail: fields({ savings_after: '€100.00' }), expected: 'Only with savings' },
        { detail: fields({ still_missing: '€50.00' }), expected: 'Shortfall €50.00' }
    ])('distinguishes a savings drawdown from a shortfall ($expected)', ({ detail, expected }) => {
        const result = makeResult({
            summary: [...fields({ price: '€500.00', short_in_bank_and_cash: '€200.00' }), ...detail]
        });
        const answer = formatFinanceResult(result, FinanceChatToolEnum.MONEY_CHECK, LanguageEnum.EN);

        expect(answer).toContain('Before bills');
        expect(answer).toContain(expected);
        expect(answer).not.toContain('Covered');
    });

    it('reports the debt scenario and no-income runway without recommendations or a perpetual forecast', () => {
        const result = makeResult({
            summary: fields({
                net_worth: '€5,000',
                in_savings: '€6,500',
                in_bank_and_cash: '€2,500',
                debts_owed: '€4,000',
                left_if_debts_paid: '€5,000',
                monthly_income: '€3,200',
                monthly_spending: '€2,000',
                monthly_left_over: '€1,200',
                months_without_income: '4.5',
                months_without_income_or_savings: '1.3'
            }),
            rows: [fields({ grew: 'Restaurants', more: '€120' })],
            note: FINANCE_TOOL_NOTE.INCOME_COVERS_SPENDING
        });
        const answer = formatFinanceResult(result, FinanceChatToolEnum.MONEY_CHECK, LanguageEnum.EN);

        expect(answer).toContain('Debt €4,000');
        expect(answer).toContain('After repayment');
        expect(answer).toContain('€5,000');
        expect(answer).toContain('Without income · with savings · 4.5 months');
        expect(answer).toContain('Without income · without savings · 1.3 months');
        expect(answer).toContain('Restaurants +€120');
        expect(answer).not.toMatch(/should|indefinitely|recommend/iu);
    });

    it('localizes the date money runs out, both no-income estimates and the account scope in French', () => {
        const result = makeResult({
            summary: fields({
                in_stocks: '€0',
                months_money_lasts: '9.5',
                runs_out: '2027-01-03',
                months_without_income: '4.5',
                months_without_income_or_savings: '1.3'
            })
        });
        const answer = formatFinanceResult(result, FinanceChatToolEnum.MONEY_CHECK, LanguageEnum.FR);

        expect(answer).toContain('Vos comptes actifs');
        expect(answer).toContain('9,5 mois · 3 janvier 2027');
        expect(answer).toContain('Sans revenu · épargne comprise · 4,5 mois');
        expect(answer).toContain('Sans revenu · hors épargne · 1,3 mois');
    });

    it('explains missing history without presenting a duration', () => {
        const result = makeResult({
            summary: fields({ net_worth: '€800' }),
            note: FINANCE_TOOL_NOTE.RUNWAY_NEEDS_HISTORY
        });
        const answer = formatFinanceResult(result, FinanceChatToolEnum.MONEY_CHECK, LanguageEnum.FR);

        expect(answer).toBe('Patrimoine net €800\nHistorique insuffisant.');
    });

    it('shows the competing names and their source in the app language', () => {
        const result = makeResult({
            summary: [],
            rows: [fields({ candidate: 'Car 2020 (account)' }), fields({ candidate: 'Car 2020 (tag)' })],
            note: FINANCE_TOOL_NOTE.AMBIGUOUS_NAME
        });
        const answer = formatFinanceResult(result, FinanceChatToolEnum.SPENDING_SUMMARY, LanguageEnum.ES);

        expect(answer).toContain('Car 2020 (cuenta)');
        expect(answer).toContain('Car 2020 (etiqueta)');
    });

    it('shows only the required monthly amount for a deadline without a stated contribution', () => {
        const result = makeResult({ summary: fields({ ...goal, deadline_months: '7', required_per_month: '€500.00' }) });

        expect(formatFinanceResult(result, FinanceChatToolEnum.SAVINGS_PLAN, LanguageEnum.EN)).toBe(
            'Target €10,000.00 · Saved €6,500.00 · Still needed €3,500.00\n7 months · Required monthly €500.00'
        );
    });

    it('confirms the deadline when the stated monthly contribution is enough', () => {
        const result = makeResult({
            summary: fields({ ...goal, ...timing, deadline_months: '12', required_per_month: '€291.67', meets_deadline: 'yes' })
        });

        expect(formatFinanceResult(result, FinanceChatToolEnum.SAVINGS_PLAN, LanguageEnum.EN)).toContain(
            '12 months · Required monthly €291.67 · On time'
        );
    });

    it('separates the savings rate and arrival date from the required rate for an earlier deadline', () => {
        const result = makeResult({
            summary: fields({ ...goal, ...timing, deadline_months: '10', required_per_month: '€350.00', meets_deadline: 'no' })
        });
        const answer = formatFinanceResult(result, FinanceChatToolEnum.SAVINGS_PLAN, LanguageEnum.EN);

        expect(answer).toContain('Target €10,000.00');
        expect(answer).toContain('Saved €6,500.00');
        expect(answer).toContain('Still needed €3,500.00');
        expect(answer).toContain('Per month €300.00 · 12 months · June 2027');
        expect(answer).toContain('10 months · Required monthly €350.00 · Late');
    });

    it('explains the surplus assumption and suppresses English sentinels for completed goals', () => {
        const projected = makeResult({ summary: fields({ ...goal, ...timing }), note: FINANCE_TOOL_NOTE.ASSUMES_SAVING_SURPLUS });
        const reached = makeResult({
            summary: fields({ target: '€500', saved_now: '€600', missing: 'nothing, the target is already reached' })
        });

        expect(formatFinanceResult(projected, FinanceChatToolEnum.SAVINGS_PLAN, LanguageEnum.FR)).toContain('tout le surplus');
        expect(formatFinanceResult(reached, FinanceChatToolEnum.SAVINGS_PLAN, LanguageEnum.ES)).toContain('Meta alcanzada.');
    });

    it('reports complete-month averages and the recorded current month without mixing the two', () => {
        const result = makeResult({
            summary: fields({
                average_spent_per_month: '€650',
                peak_month: '2026-05',
                peak_spent: '€650',
                average_income_per_month: '€1,000',
                average_left_over_per_month: '€350',
                left_over_share: '35% of income'
            }),
            rows: [fields({ month: '2026-06', spent: '€199' }), fields({ month: '2026-05', spent: '€650' })]
        });
        const answer = formatFinanceResult(result, FinanceChatToolEnum.SPENDING_TREND, LanguageEnum.EN);

        expect(answer).toContain('35%');
        expect(answer).toContain('€350');
        expect(answer).toContain('June 2026 €199');
        expect(answer).toContain('May 2026 €650');
    });

    it.each(Object.values(FinanceChatToolEnum))('suppresses partial values when rates are missing for %s', tool => {
        const result = makeResult({
            note: UNVALUED_ACCOUNTS_RESULT.note,
            summary: fields({ total: '€200', price: '€200', monthly_total: '€200', net_worth: '€200' }),
            rows: [fields({ name: 'Test', amount: '€200', spent: '€200' })]
        });

        expect(formatFinanceResult(result, tool, LanguageEnum.ES)).toBe('Faltan tipos de cambio.');
    });

    it.each(Object.values(LanguageEnum))('distinguishes unavailable data from zeroes and projected dates in %s', language => {
        const noBudget = makeResult({ summary: [], note: FINANCE_TOOL_NOTE.NO_BUDGET });
        const noData = makeResult({ summary: [], resolvedNames: ['Coffee 31'], note: FINANCE_TOOL_NOTE.NO_DATA });
        const short = makeResult({ summary: fields(goal), note: FINANCE_TOOL_NOTE.RUNWAY_NEEDS_HISTORY });
        const noSurplus = makeResult({ summary: fields(goal), note: FINANCE_TOOL_NOTE.NOTHING_LEFT_TO_SAVE });
        const missing = formatFinanceResult(UNVALUED_ACCOUNTS_RESULT, FinanceChatToolEnum.MONEY_CHECK, language);
        const first = formatFinanceResult(short, FinanceChatToolEnum.SAVINGS_PLAN, language);
        const second = formatFinanceResult(noSurplus, FinanceChatToolEnum.SAVINGS_PLAN, language);

        expect(missing).toBeTruthy();
        expect(missing).not.toMatch(/\d|_/u);
        expect(formatFinanceResult(noBudget, FinanceChatToolEnum.BUDGET_STATUS, language)).toBeTruthy();
        expect(formatFinanceResult(noData, FinanceChatToolEnum.SPENDING_SUMMARY, language)).toContain('Coffee 31');
        expect(first).toBeTruthy();
        expect(second).toBeTruthy();
        expect(first).not.toBe(second);
        expect(first).not.toContain('2027');
        expect(second).not.toContain('2027');
    });
});
