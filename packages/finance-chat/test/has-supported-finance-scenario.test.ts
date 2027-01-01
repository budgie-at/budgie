import { describe, expect, it } from 'bun:test';

import { FinanceChatToolEnum } from '../src/engine/enum/finance-chat-tool.enum';
import { hasSupportedFinanceScenario } from '../src/engine/utils/has-supported-finance-scenario.util';

const acceptsPrice = (question: string, price: number, baseCurrency = 'EUR') =>
    hasSupportedFinanceScenario(FinanceChatToolEnum.MONEY_CHECK, { price }, { question, baseCurrency });

describe('hasSupportedFinanceScenario', () => {
    it.each([
        ['Can I afford 200?', 200],
        ['Can I afford a €1,500 holiday in August?', 1500],
        ['Can I afford €1,500 in 6 months?', 1500],
        ['Kann ich mir ein Fahrrad für 800 € leisten?', 800],
        ['Can I afford 200eur?', 200],
        ['EUR 1 200,50?', 1200.5]
    ] as const)('accepts a current balance comparison for %s', (question, amount) => {
        expect(acceptsPrice(question, amount)).toBe(true);
    });

    it.each([
        ['Can I afford it in 6 months?', 6],
        ['Can I afford €1,500 in 6 months?', 6],
        ['Can I afford 5 tickets?', 5],
        ['Can I afford €5 a month?', 5],
        ['What about 200usd?', 200],
        ['What about usd 200?', 200],
        ['What about $200?', 200],
        ['Can I afford 5 million euros?', 5],
        ['Can I afford €5 million?', 5],
        ['Can I afford €5k?', 5],
        ['Can I afford €5e6?', 5],
        ['Can I afford €5 or €10?', 5],
        ['Can I afford -€200?', 200],
        ['Can I afford 10%?', 10],
        ['Can I afford this in 2027?', 2027]
    ] as const)('rejects a fabricated or ambiguous price for %s', (question, amount) => {
        expect(acceptsPrice(question, amount)).toBe(false);
    });

    it('matches an attached lowercase currency code only to its own base currency', () => {
        expect(acceptsPrice('What about 200usd?', 200, 'USD')).toBe(true);
    });

    it.each([
        'Can I save €1,200 in 12 months?',
        'Kann ich in 12 Monaten 1.200 € sparen?',
        'Чи накопичу €1 200 за 12 місяців?',
        'Puis-je économiser 1 200 € en 12 mois ?',
        '¿Puedo ahorrar 1200 € en 12 meses?'
    ])('requires the stated savings deadline in %s', question => {
        const ask = { question, baseCurrency: 'EUR' };

        expect(hasSupportedFinanceScenario(FinanceChatToolEnum.SAVINGS_PLAN, { target: 1200, months: 12 }, ask)).toBe(true);
        expect(hasSupportedFinanceScenario(FinanceChatToolEnum.SAVINGS_PLAN, { target: 1200 }, ask)).toBe(false);
        expect(hasSupportedFinanceScenario(FinanceChatToolEnum.SAVINGS_PLAN, { target: 1200, months: 6 }, ask)).toBe(false);
    });

    it('distinguishes the monthly deposit and the target even when the deposit comes first', () => {
        const ask = { question: 'If I save €300 a month, when will I have €10,000 in savings?', baseCurrency: 'EUR' };

        expect(hasSupportedFinanceScenario(FinanceChatToolEnum.SAVINGS_PLAN, { target: 10000, monthly: 300 }, ask)).toBe(true);
        expect(hasSupportedFinanceScenario(FinanceChatToolEnum.SAVINGS_PLAN, { target: 300, monthly: 10000 }, ask)).toBe(false);
        expect(hasSupportedFinanceScenario(FinanceChatToolEnum.SAVINGS_PLAN, { target: 10000 }, ask)).toBe(false);
    });

    it.each(['by August', 'by 2027-01-15', 'in 2 years'])('does not silently ignore or invent a duration for %s', deadline => {
        const ask = { question: `Can I save €1,200 ${deadline}?`, baseCurrency: 'EUR' };

        expect(hasSupportedFinanceScenario(FinanceChatToolEnum.SAVINGS_PLAN, { target: 1200 }, ask)).toBe(false);
        expect(hasSupportedFinanceScenario(FinanceChatToolEnum.SAVINGS_PLAN, { target: 1200, months: 2 }, ask)).toBe(false);
    });
});
