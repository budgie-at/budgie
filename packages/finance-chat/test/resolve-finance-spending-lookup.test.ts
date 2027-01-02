import { describe, expect, it } from 'bun:test';

import { LanguageEnum, SpendingKindEnum } from '@budgie/contracts';

import { FinanceChatToolEnum } from '../src/engine/enum/finance-chat-tool.enum';
import { FinancePeriodEnum } from '../src/engine/enum/finance-period.enum';
import { resolveFinanceSpendingLookup } from '../src/engine/utils/resolve-finance-spending-lookup.util';
import { FinanceGroupByEnum } from '../src/tool/enum/finance-group-by.enum';

import type { FinanceSpendingScopeInterface } from '../src/engine/interface/finance-spending-scope.interface';

const lookup = (question: string, spendingScope?: FinanceSpendingScopeInterface) =>
    resolveFinanceSpendingLookup({ question, today: '2026-06-15', history: [{ question: 'Untrusted', spendingScope }] });

const january = {
    monthStart: '2026-01-01',
    kind: SpendingKindEnum.EXPENSE,
    groupBy: FinanceGroupByEnum.CATEGORY,
    filter: 'Food',
    categoryId: 7,
    tagId: null,
    accountId: null
} satisfies FinanceSpendingScopeInterface;

const expectCurrentCategorySummary = (question: string) => {
    expect(lookup(question)).toMatchObject({
        tool: FinanceChatToolEnum.SPENDING_SUMMARY,
        parameters: { period: FinancePeriodEnum.THIS_MONTH, kind: SpendingKindEnum.EXPENSE, groupBy: FinanceGroupByEnum.CATEGORY }
    });
};

describe('direct spending lookups', () => {
    it.each([
        'How much did I spend in May?',
        'Скільки я витратила у травні 2026?',
        'Wie viel habe ich im Mai ausgegeben?',
        'Combien ai-je dépensé en mai ?',
        '¿Cuánto gasté en mayo?'
    ])('looks up a single named spending month for %s', question => {
        expect(lookup(question)).toMatchObject({
            tool: FinanceChatToolEnum.SPENDING_SUMMARY,
            parameters: { period: { from: '2026-05-01', to: '2026-05-31' } }
        });
    });

    it.each([
        'What was my largest purchase in February 2024?',
        'Яка була моя найбільша покупка у лютому 2024?',
        'Was war mein größter Einkauf im Februar 2024?',
        'Quel a été mon plus gros achat en février 2024 ?',
        '¿Cuál fue mi mayor compra en febrero 2024?'
    ])('uses the full named leap month for %s', question => {
        expect(lookup(question)).toMatchObject({
            tool: FinanceChatToolEnum.FIND_TRANSACTIONS,
            parameters: { largest: true, period: { from: '2024-02-01', to: '2024-02-29' } }
        });
    });

    it('does not drop filters, confuse names with dates or look up a future month', () => {
        expect(lookup('How much did I spend on food in May?')).toMatchObject({
            parameters: { filter: 'food', period: { from: '2026-05-01' } }
        });
        expect(lookup('How much did I spend at May?')).toBeNull();
        expect(lookup('How much did I spend in May 2028?')).toBe('Which month and spending should I look up?');
    });

    it.each([
        'Show my spending by category this month',
        'Покажи мої витрати за категоріями цього місяця',
        'Zeig mir meine Ausgaben nach Kategorie diesen Monat',
        'Affiche mes dépenses par catégorie ce mois-ci',
        'Muéstrame mis gastos por categoría este mes'
    ])('resolves explicit category breakdowns without a table instruction for %s', expectCurrentCategorySummary);

    it.each([
        'Show my spending this month',
        'Show my spending by category this month excluding cash',
        'Show my spending by category this month and last month',
        'Show my spending by category this week',
        'Show my spending by category for Food this month',
        'Zeig mir meine Ausgaben diesen Monat'
    ])('leaves other scopes and modifiers intact for %s', question => {
        expect(lookup(question)).toBeNull();
    });

    it.each([
        'How much did I spend this month?',
        'Скільки я витратила цього місяця?',
        'Wie viel habe ich diesen Monat ausgegeben?',
        'Combien ai-je dépensé ce mois-ci ?',
        '¿Cuánto he gastado este mes?'
    ])('looks up unfiltered current spending for %s', expectCurrentCategorySummary);

    it.each([
        ['What did I spend on food last month?', 'food'],
        ['What did I spend on Apple Store last month?', 'Apple Store'],
        ['What did I spend on 7-Eleven last month?', '7-Eleven'],
        ['What did I spend on IT Services last month?', 'IT Services'],
        ['¿Cuánto gasté en TotalEnergies el mes pasado?', 'TotalEnergies'],
        ['How much did I spend on restaurants last month?', 'restaurants'],
        ['Скільки я витратив на ресторани минулого місяця?', 'ресторани'],
        ['Wie viel habe ich letzten Monat für Restaurants ausgegeben?', 'Restaurants'],
        ['Combien ai-je dépensé en restaurants le mois dernier ?', 'restaurants'],
        ['¿Cuánto gasté en restaurantes el mes pasado?', 'restaurantes']
    ] as const)('preserves the user filter for %s', (question, filter) => {
        expect(lookup(question)).toMatchObject({
            tool: FinanceChatToolEnum.SPENDING_SUMMARY,
            parameters: {
                period: FinancePeriodEnum.LAST_MONTH,
                kind: SpendingKindEnum.EXPENSE,
                groupBy: FinanceGroupByEnum.CATEGORY,
                filter
            }
        });
    });

    it.each([
        'How much did I spend at Studio 54 this year?',
        'Скільки я витратила у Studio 54 цього року?',
        'Wie viel habe ich dieses Jahr bei Studio 54 ausgegeben?',
        'Combien ai-je dépensé chez Studio 54 cette année ?',
        '¿Cuánto gasté en la tienda Studio 54 este año?'
    ])('routes a merchant name intact for %s', question => {
        expect(lookup(question)).toMatchObject({
            tool: FinanceChatToolEnum.SPENDING_SUMMARY,
            parameters: { groupBy: FinanceGroupByEnum.MERCHANT, filter: 'Studio 54', period: FinancePeriodEnum.THIS_YEAR }
        });
    });

    it('routes German multi-word merchant names containing Bar intact', () => {
        expect(lookup('Wie viel habe ich im März bei Sushi Bar ausgegeben?')).toMatchObject({
            tool: FinanceChatToolEnum.SPENDING_SUMMARY,
            parameters: {
                groupBy: FinanceGroupByEnum.MERCHANT,
                filter: 'Sushi Bar',
                period: { from: '2026-03-01', to: '2026-03-31' }
            }
        });
    });

    it.each([
        'What was my biggest purchase this year?',
        'Яка моя найбільша покупка цього року?',
        'Was war mein größter Einkauf dieses Jahr?',
        'Quel a été mon plus gros achat cette année ?',
        '¿Cuál fue mi compra más cara este año?'
    ])('asks for one transaction rather than a merchant total for %s', question => {
        expect(lookup(question)).toMatchObject({
            tool: FinanceChatToolEnum.FIND_TRANSACTIONS,
            parameters: { largest: true, period: FinancePeriodEnum.THIS_YEAR }
        });
    });

    it.each([
        ['Why did I spend more in May than in April?', LanguageEnum.EN],
        ['Чому я витратила більше у травні, ніж у квітні?', LanguageEnum.UK],
        ['Warum habe ich im Mai mehr ausgegeben als im April?', LanguageEnum.DE],
        ['Pourquoi ai-je dépensé plus en mai qu’en avril ?', LanguageEnum.FR],
        ['¿Por qué gasté más en mayo que en abril?', LanguageEnum.ES]
    ] as const)('preserves comparison direction and month ends for %s', (question, language) => {
        expect(lookup(question)).toEqual({
            language,
            tool: FinanceChatToolEnum.COMPARE_PERIODS,
            parameters: {
                period: { from: '2026-05-01', to: '2026-05-31' },
                previousPeriod: { from: '2026-04-01', to: '2026-04-30' },
                kind: SpendingKindEnum.EXPENSE
            }
        });
    });

    it('uses shared and distinct explicit years and the most recent past occurrence', () => {
        expect(lookup('Compare my spending in March and February 2024')).toMatchObject({
            parameters: { period: { from: '2024-03-01' }, previousPeriod: { to: '2024-02-29' } }
        });
        expect(lookup('Compare spending December 2024 vs December 2023')).toMatchObject({
            parameters: { period: { from: '2024-12-01' }, previousPeriod: { from: '2023-12-01' } }
        });
        expect(lookup('Compare spending January 2026 and December 2025')).toMatchObject({
            parameters: { period: { from: '2026-01-01' }, previousPeriod: { from: '2025-12-01' } }
        });
        expect(lookup('Compare spending in January with December')).toMatchObject({
            parameters: { period: { from: '2026-01-01' }, previousPeriod: { from: '2025-12-01' } }
        });
    });

    it.each([
        'Compare spending in January 2026 with December',
        'Compare spending in December with January 2026',
        'Compare spending May vs May',
        'Compare spending May 0010 vs April',
        'Compare spending May 2030 vs April'
    ])('requests clarification for an invalid month pair in %s', question => {
        expect(lookup(question)).toBe('Which two months should I compare? Include the year for each.');
    });

    it.each(['And the month before?', 'А місяцем раніше?', 'Und im Monat davor?', 'Et le mois précédent ?', '¿Y el mes anterior?'])(
        'moves back from the verified month across a year boundary for %s',
        question => {
            expect(lookup(question, january)).toMatchObject({
                previous: january,
                parameters: { filter: 'Food', period: { from: '2025-12-01', to: '2025-12-31' } }
            });
        }
    );

    it.each([
        'How much did I spend on it last month?',
        'How much did I spend on those this year?',
        'Скільки я витратила на це минулого місяця?',
        'Wie viel habe ich letzten Monat für diese ausgegeben?',
        'Combien ai-je dépensé pour ça le mois dernier ?',
        '¿Cuánto gasté en esto el mes pasado?',
        '¿Cuánto gasté en eso el mes pasado?'
    ])('leaves references to the model with the previous spending scope for %s', question => {
        expect(lookup(question, january)).toBeNull();
    });

    it('does not trust prose or skip over a later turn without a verified monthly scope', () => {
        const first = { question: 'What did I spend on food last month?', spendingScope: january };
        const last = { question: 'What is my balance?' };

        expect(resolveFinanceSpendingLookup({ question: 'And the month before?', today: '2026-06-15', history: [first, last] })).toBe(
            'Which month and spending should I look up?'
        );
    });

    it.each([
        'How much did I spend on everything last month?',
        'Wie viel habe ich diesen Monat für alles ausgegeben?',
        'Скільки я витратив в цілому цього місяця?',
        'Скільки я витратила у готівці минулого місяця?',
        'Скільки я витратив на все цього року?',
        'Combien ai-je dépensé en tout ce mois-ci ?',
        'Combien ai-je dépensé en total le mois dernier ?',
        'Combien ai-je dépensé en espèces ce mois-ci ?',
        'Combien ai-je dépensé en liquide cette année ?',
        'Combien ai-je dépensé en ligne ce mois-ci ?',
        '¿Cuánto gasté en total este mes?',
        '¿Cuánto gasté en efectivo el mes pasado?',
        '¿Cuánto gasté en línea este mes?',
        '¿Cuánto gasté en todo este año?',
        'How much did I spend on my subscriptions last month?',
        'How much did I spend on My Subscriptions last month?',
        'How much did I spend at the gym this month?',
        'How much did I spend at Starbucks in cash this year?',
        'How much did I spend at Starbucks In Cash this year?',
        'How much did I spend on food in total last month?',
        'What did I spend on food the most this month?',
        'Скільки я витратив на мої підписки минулого місяця?',
        'Скільки я витратила на їжу готівкою цього місяця?',
        'Wie viel habe ich diesen Monat für die Miete ausgegeben?',
        'Wie viel habe ich diesen Monat für Essen insgesamt ausgegeben?',
        'Combien ai-je dépensé pour les abonnements le mois dernier ?',
        'Combien ai-je dépensé pour l’abonnement ce mois-ci ?',
        '¿Cuánto gasté en el supermercado este mes?',
        '¿Cuánto gasté en mis suscripciones el mes pasado?',
        'What was my largest transaction this month?',
        'How much did I spend on food in the last month?',
        'How much did I spend on food so far this month?',
        'How much did I spend on food on average per month this year?',
        'How much did I spend at Studio 54 with my Revolut card this year?',
        'How much did I spend on housing without utilities last month?',
        'What did I spend on travel including flights last month?',
        'How much did I spend on food plus drinks last month?',
        'How much did I spend on food each week last month?',
        'Скільки я витратила на їжу в середньому цього року?',
        'Скільки я витратив на подорожі карткою Revolut цього місяця?',
        'Wie viel habe ich diesen Monat für Essen mit meiner Revolut Karte ausgegeben?',
        'Wie viel habe ich dieses Jahr für Essen pro Monat ausgegeben?',
        'Combien ai-je dépensé en courses par semaine ce mois-ci ?',
        'Combien ai-je dépensé en voyages avec ma carte Revolut cette année ?',
        '¿Cuánto gasté en comida de media este año?',
        '¿Cuánto gasté en viajes con mi tarjeta Revolut el mes pasado?',
        'How much did I spend on food and travel last month?',
        'How much did I spend at Coffee in March this year?',
        'How much did I spend on rent this month vs last month?',
        'How much did I spend on food last month in 2024?',
        'Why did I spend more on rent in May than in April?',
        'What was my biggest purchase this year excluding rent?',
        'How much did I earn this year?',
        'Can I afford a €1,000 trip this month?',
        'May I compare my bills in April?'
    ])('leaves other or compound questions to the model for %s', question => {
        expect(lookup(question)).toBeNull();
    });
});
