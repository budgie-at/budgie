import { describe, expect, it } from 'bun:test';

import { LanguageEnum, SpendingKindEnum } from '@budgie/contracts';

import { FINANCE_INSIGHT_CLARIFICATION } from '../src/engine/constant/finance-insight-clarification.constant';
import { FinanceChatToolEnum } from '../src/engine/enum/finance-chat-tool.enum';
import { FinanceInsightKindEnum } from '../src/engine/enum/finance-insight-kind.enum';
import { resolveFinanceInsight } from '../src/engine/utils/resolve-finance-insight.util';
import { FinanceGroupByEnum } from '../src/tool/enum/finance-group-by.enum';

import type { FinanceChatTurnInterface } from '../src/engine/interface/finance-chat-turn.interface';

const today = '2026-06-15';
const may = { from: '2026-05-01', to: '2026-05-31' };
const april = { from: '2026-04-01', to: '2026-04-30' };
const current = { from: '2026-06-01', to: today };
const cut = 'What if I cut restaurant spending in half?';
const trend = 'Show me the last six months';
const lookup = (question: string, history: readonly FinanceChatTurnInterface[] = [], day = today) =>
    resolveFinanceInsight({ question, history, today: day });
const change = { question: 'Savings?', insightScope: { kind: FinanceInsightKindEnum.CHANGE, today, ...may } } as const;
const expense = {
    question: 'Groceries',
    spendingScope: {
        monthStart: may.from,
        kind: SpendingKindEnum.EXPENSE,
        groupBy: FinanceGroupByEnum.CATEGORY,
        filter: 'Groceries',
        categoryId: 31,
        accountId: null,
        tagId: null
    }
} as const;

describe('offline savings questions', () => {
    it.each([
        ['Why am I saving less this month?', LanguageEnum.EN],
        ['Why do I save less this month?', LanguageEnum.EN],
        ['Чому я цього місяця відкладаю менше?', LanguageEnum.UK],
        ['Чому я цього місяця більше відкладаю?', LanguageEnum.UK],
        ['Warum spare ich diesen Monat weniger?', LanguageEnum.DE],
        ['Pourquoi ai-je moins épargné ce mois-ci ?', LanguageEnum.FR],
        ['Pourquoi est-ce que j’économise plus ce mois-ci ?', LanguageEnum.FR],
        ['¿Por qué ahorro menos este mes?', LanguageEnum.ES]
    ] as const)('compares this month with its predecessor for %s', (question, language) => {
        expect(lookup(question)).toEqual({
            language,
            tool: FinanceChatToolEnum.COMPARE_PERIODS,
            insight: { kind: FinanceInsightKindEnum.CHANGE, today },
            parameters: { period: { ...current, to: '2026-06-30' }, previousPeriod: may }
        });
    });

    it.each([
        'Why did I save less in May than in April?',
        'Чому я заощадила менше у травні, ніж у квітні?',
        'Warum habe ich im Mai weniger gespart als im April?',
        'Pourquoi ai-je épargné moins en mai qu’en avril ?',
        '¿Por qué ahorré menos en mayo que en abril?'
    ])('resolves both named months in order for %s', question => {
        expect(lookup(question)).toMatchObject({ parameters: { period: may, previousPeriod: april } });
    });

    it.each([
        'What was unusual about my spending this month?',
        'What stood out in my spending last month?',
        'Що було незвичного у моїх витратах цього місяця?',
        'Was war an meinen Ausgaben diesen Monat ungewöhnlich?',
        'Was fällt an meinen Ausgaben im März auf?',
        'Qu’est-ce qui est ressorti de mes dépenses le mois dernier ?',
        'Qu’est-ce qui ressort dans mes dépenses ce mois-ci ?',
        '¿Qué destacó en mis gastos este mes?'
    ])('requests the included purchase only for a notable expense question such as %s', question => {
        expect(lookup(question)).toMatchObject({ insight: { kind: FinanceInsightKindEnum.NOTABLE } });
    });

    it.each([
        [cut, 'restaurant', 50],
        ['What if I cut Restaurants & Cafes by 1%?', 'Restaurants & Cafes', 1],
        ['What if I spent 100% less on restaurants?', 'restaurants', 100],
        ['Що, якщо я скорочу витрати на ресторани вдвічі?', 'ресторани', 50],
        ['А що як я зменшу витрати на таксі на 15 %?', 'таксі', 15],
        ['Що як скоротити витрати на одяг наполовину?', 'одяг', 50],
        ['Was wäre, wenn ich meine Ausgaben für Restaurants halbiere?', 'Restaurants', 50],
        ['Et si je réduisais mes dépenses de restaurants de moitié ?', 'restaurants', 50],
        ['Et si je diminuais de moitié les dépenses pour Voyages ?', 'Voyages', 50],
        ['Et si je réduisais mes dépenses pour la santé de 18 % ?', 'santé', 18],
        ['¿Y si reduzco mis gastos en restaurantes en un 20 %?', 'restaurantes', 20]
    ] as const)('reads just a date and a new category for %s', (question, filter, percent) => {
        expect(lookup(question, [change])).toMatchObject({
            tool: FinanceChatToolEnum.SPENDING_SUMMARY,
            insight: { kind: FinanceInsightKindEnum.CUT, today, percent },
            parameters: { period: may, filter }
        });
    });

    it.each([
        trend,
        'Покажи останні шість місяців',
        'Zeig mir die letzten 6 Monate',
        'Montre-moi les six derniers mois',
        'Muéstrame los últimos seis meses'
    ])('only connects %s to a verified savings turn', question => {
        expect(lookup(question, [expense])).toBeNull();
        expect(lookup(question, [change, { question: 'Other' }])).toBeNull();
        expect(lookup(question, [change])).toMatchObject({
            tool: FinanceChatToolEnum.SPENDING_TREND,
            insight: { kind: FinanceInsightKindEnum.HISTORY }
        });
    });

    it.each([
        'Show my actual savings over the last six months',
        'Покажи мої заощадження за останні 6 місяців',
        'Zeig mir meine Ersparnisse für die letzten sechs Monate',
        'Montre-moi mon épargne sur les six derniers mois',
        'Muéstrame mis ahorros de los últimos seis meses'
    ])('requests actual history explicitly without context for %s', question => {
        expect(lookup(question)).toMatchObject({ insight: { kind: FinanceInsightKindEnum.HISTORY } });
    });

    it.each([
        'What if I cut restaurants by a third?',
        'What if I cut restaurants to 50%?',
        'What if I cut restaurants by 0%?',
        'What if I cut restaurants by 101%?',
        'What if I cut restaurants by 1.5%?',
        'What if I cut restaurants by 20% and groceries by 10%?',
        'What if I cut restaurants and groceries by 20%?',
        'What if I cut restaurants by 20% each month?',
        'What if I cut restaurants by another 20%?',
        'What if I cut that by half?',
        'Should I cut restaurants in half?',
        'Why did I save less in May than in May?',
        'Why did I save less in December 2026 than in January?',
        'Why did I save less in May 2028?',
        'Why am I saving less this week?',
        'Show me the last six months with that cut',
        'Show me hypothetical savings over the last six months'
    ])('clarifies ambiguous or unsupported requests without generation for %s', question => {
        expect(lookup(question, [change])).toBe(FINANCE_INSIGHT_CLARIFICATION[LanguageEnum.EN]);
    });

    it.each([
        ['What if I cut coffee next week by 15%?', LanguageEnum.EN],
        ['Що як я скорочу витрати на таксі у вихідні на 25%?', LanguageEnum.UK],
        ['А що як я зменшу витрати на одяг на третину?', LanguageEnum.UK],
        ['Що як я скорочу витрати на каву до 12%?', LanguageEnum.UK],
        ['Was wäre, wenn ich meine Ausgaben für Kaffee am Sonntag halbiere?', LanguageEnum.DE],
        ['Was passiert, wenn ich meine Ausgaben für Reisen nächste Woche um 15% kürze?', LanguageEnum.DE],
        ['Et si je réduisais mes dépenses pour les voyages demain de moitié ?', LanguageEnum.FR],
        ['¿Y si reduzco mis gastos en viajes mañana un 15%?', LanguageEnum.ES]
    ] as const)('clarifies qualifiers instead of including them in a category for %s', (question, language) => {
        expect(lookup(question)).toBe(FINANCE_INSIGHT_CLARIFICATION[language]);
    });

    it.each([
        ['Що як я скорочу витрати на таксі у квітні на 10%?', 'таксі'],
        ['Was passiert, wenn ich im April meine Ausgaben für Kleidung um 10% senke?', 'Kleidung'],
        ['Et si je réduisais mes dépenses pour Transport de 10 % en avril ?', 'Transport']
    ] as const)('extracts the named month separately from the category for %s', (question, filter) => {
        expect(lookup(question, [change])).toMatchObject({
            parameters: { filter, period: april },
            insight: { kind: FinanceInsightKindEnum.CUT, percent: 10 }
        });
    });

    it.each([
        'Why did I spend more in May than in April?',
        'Did I spend less than last month?',
        'Did I spend 20% less than last month?',
        'Why did I spend less on groceries this month?',
        'How much did I spend on cutlery in April?',
        'How can I reduce my spending?',
        'How can I reduce my debt?',
        'Should I cut my subscriptions?',
        'How much did my spending decrease in May?',
        'How long will my savings last if I spend less?',
        'What if prices rise 5%?',
        'What if I spend 50% of my income on rent?',
        'Should I cut my budget by 10%?',
        'Are my savings more than my debt?',
        'Why should I save more?',
        'Why should I save money?',
        'Why is saving money important?',
        'Why is saving more important?',
        'Why is it important to save more?',
        'Why is saving more money important?',
        "Why can't I save money?",
        'Why do I need savings?',
        'Why do I need to save more?',
        'Чому важливо заощаджувати?',
        'Чому я не можу заощадити?',
        'Чи варто відкладати 20% зарплати?',
        'Warum sollte ich sparen?',
        'Warum ist Sparen wichtig?',
        'Pourquoi épargner ?',
        'Pourquoi épargner plus ?',
        'Pourquoi devrais-je économiser plus ?',
        '¿Por qué debería ahorrar más?',
        '¿Por qué ahorrar más?',
        '¿Por qué no puedo ahorrar?',
        'Як я можу зменшити свої витрати?',
        'Як я можу зменшити свій борг?',
        'Чи варто мені скоротити підписки?',
        'На скільки зменшилися мої витрати у травні?',
        'На скільки вистачить моїх заощаджень, якщо я витрачатиму менше?',
        'Що як ціни зростуть на 5%?',
        'Чи мої заощадження більші за мій борг?',
        'Wie kann ich meine Ausgaben reduzieren?',
        'Wie kann ich meine Schulden reduzieren?',
        'Soll ich meine Abos kürzen?',
        'Wie stark sind meine Ausgaben im Mai gesunken?',
        'Wie lange reichen meine Ersparnisse, wenn ich weniger ausgebe?',
        'Was wäre, wenn die Preise um 5% steigen?',
        'Sind meine Ersparnisse höher als meine Schulden?',
        'Comment puis-je réduire mes dépenses ?',
        'Comment réduire mes dettes ?',
        'Devrais-je réduire mes abonnements ?',
        'De combien mes dépenses ont-elles diminué en mai ?',
        'Combien de temps mon épargne durera-t-elle si je dépense moins ?',
        'Et si les prix augmentaient de 5 % ?',
        'Mon épargne est-elle supérieure à mes dettes ?',
        '¿Cómo puedo reducir mis gastos?',
        '¿Cómo puedo reducir mi deuda?',
        '¿Debería recortar mis suscripciones?',
        '¿Cuánto disminuyeron mis gastos en mayo?',
        '¿Cuánto durarán mis ahorros si gasto menos?',
        '¿Y si los precios suben un 5%?',
        '¿Son mis ahorros mayores que mi deuda?',
        'Wie viel habe ich im Mai weniger ausgegeben als im April?',
        'Warum habe ich im Mai weniger ausgegeben als im April?',
        'Pourquoi ai-je dépensé moins en mai qu’en avril ?',
        '¿Por qué gasté menos en mayo que en abril?',
        'Чи я витратила менше у травні, ніж у квітні?',
        'На чому я можу зекономити?',
        'If I save €300 a month, when will I have €10,000 in savings?',
        'How much do I need in savings in 12 months?',
        'Скільки відкладати щомісяця, щоб накопичити 20000 гривень за 12 місяців?',
        'Wie viel muss ich sparen, um in 12 Monaten 10.000 € zu haben?',
        'Combien dois-je épargner pour avoir 10 000 € dans 12 mois ?',
        '¿Cuánto debería ahorrar para tener 10 000 € en 12 meses?',
        'How much should I save each month to have €10,000 in 12 months?',
        'Why is my savings account down?',
        'How much did I spend on groceries this month?',
        'Did I spend money on anything unusual lately?',
        'Am I on budget?',
        trend
    ])('leaves other routes alone for %s', question => {
        expect(lookup(question)).toBeNull();
    });

    it('keeps a month word intact when it is part of a category name', () => {
        expect(lookup('What if I cut spending on May Flowers by 20%?', [change])).toMatchObject({
            tool: FinanceChatToolEnum.SPENDING_SUMMARY,
            insight: { kind: FinanceInsightKindEnum.CUT, today, percent: 20 },
            parameters: { period: may, filter: 'May Flowers' }
        });
        expect(lookup('What if I cut spending on May Flowers in April by 20%?', [change])).toMatchObject({
            tool: FinanceChatToolEnum.SPENDING_SUMMARY,
            insight: { kind: FinanceInsightKindEnum.CUT, today, percent: 20 },
            parameters: { period: april, filter: 'May Flowers' }
        });
        expect(lookup('What if I cut spending on Austin May Festival by 20%?', [change])).toMatchObject({
            tool: FinanceChatToolEnum.SPENDING_SUMMARY,
            insight: { kind: FinanceInsightKindEnum.CUT, today, percent: 20 },
            parameters: { period: may, filter: 'Austin May Festival' }
        });
        expect(lookup('Що якщо я скорочу витрати на рахунки на 20%?', [change])).toMatchObject({
            tool: FinanceChatToolEnum.SPENDING_SUMMARY,
            insight: { kind: FinanceInsightKindEnum.CUT, today, percent: 20 },
            parameters: { period: may, filter: 'рахунки' }
        });
        expect(lookup('What if I cut account fees by 20%?', [change])).toMatchObject({
            tool: FinanceChatToolEnum.SPENDING_SUMMARY,
            insight: { kind: FinanceInsightKindEnum.CUT, today, percent: 20 },
            parameters: { period: may, filter: 'account fees' }
        });
    });

    it('never applies a hypothetical twice and never looks behind a newer turn', () => {
        const previous = { ...change, insightScope: { ...change.insightScope, kind: FinanceInsightKindEnum.CUT } };

        expect(lookup(cut, [previous])).toMatchObject({ parameters: { period: may }, insight: { percent: 50 } });
        expect(lookup(cut, [previous, { question: 'No source' }])).toMatchObject({ parameters: { period: current } });
        expect(lookup(cut, [expense])).toMatchObject({ parameters: { period: may, filter: 'restaurant' } });
        expect(lookup('What if I cut restaurants by 10% in April?', [previous])).toMatchObject({ parameters: { period: april } });
    });

    it('expires savings at midnight but retains an absolute spending month', () => {
        const tomorrow = '2026-06-16';

        expect(lookup(cut, [change], tomorrow)).toBe(FINANCE_INSIGHT_CLARIFICATION[LanguageEnum.EN]);
        expect(lookup(trend, [change], tomorrow)).toBe(FINANCE_INSIGHT_CLARIFICATION[LanguageEnum.EN]);
        expect(lookup(cut, [expense], tomorrow)).toMatchObject({ parameters: { period: may } });
        expect(lookup('What if I cut restaurants by 10% in April?', [change], tomorrow)).toMatchObject({ parameters: { period: april } });
    });

    it('refuses future or invalid inherited dates', () => {
        for (const monthStart of ['2026-07-01', '2026-04-02', '2026-02-31', '2026-06']) {
            expect(lookup(cut, [{ ...expense, spendingScope: { ...expense.spendingScope, monthStart } }])).toBe(
                FINANCE_INSIGHT_CLARIFICATION[LanguageEnum.EN]
            );
        }
    });
});
