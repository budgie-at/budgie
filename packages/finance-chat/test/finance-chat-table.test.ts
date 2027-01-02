import { BudgetPaceStatusEnum } from '@budgie/budget';
import { LanguageEnum, SpendingKindEnum } from '@budgie/contracts';
import { expect, layer } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';
import * as Stream from 'effect/Stream';

import { FinanceInsightRequest } from '../src/engine/constant/finance-insight-request.constant';
import { FINANCE_TABLE_CLARIFICATION } from '../src/engine/constant/finance-table-clarification.constant';
import { FinanceChatEventEnum } from '../src/engine/enum/finance-chat-event.enum';
import { FinanceChatToolEnum } from '../src/engine/enum/finance-chat-tool.enum';
import { FinanceChatVisualKindEnum } from '../src/engine/enum/finance-chat-visual-kind.enum';
import { FinanceInsightKindEnum } from '../src/engine/enum/finance-insight-kind.enum';
import { FinancePeriodEnum } from '../src/engine/enum/finance-period.enum';
import { makeFinanceToolDefinition } from '../src/engine/utils/make-finance-tool-definition.util';
import { resolveFinanceInsight } from '../src/engine/utils/resolve-finance-insight.util';
import { resolveFinanceTableRequest } from '../src/engine/utils/resolve-finance-table-request.util';
import { FinanceGroupByEnum } from '../src/tool/enum/finance-group-by.enum';

import { ASK_INPUT, makeScriptedModel, makeSource, runAsk } from './harness/finance-chat-harness';
import { makeResult, makeSpendingTool } from './harness/finance-tool-fixture';
import { TestDbLayer } from './test-context';

import type { FinanceChatAskInterface } from '../src/engine/interface/finance-chat-ask.interface';
import type { FinanceChatVisual } from '../src/engine/interface/finance-chat-visual.type';

const period = { from: new Date(2025, 10, 1), to: new Date(2025, 10, 30) };
const windowLabel = (language: string) =>
    new Intl.DateTimeFormat(language, { day: 'numeric', month: 'short', year: 'numeric' }).formatRange(period.from, period.to);
const visual = {
    kind: FinanceChatVisualKindEnum.AMOUNTS,
    symbol: '€',
    rows: [
        { title: 'Food', amount: 12_340_000, limit: null },
        { title: 'Private merchant', amount: 4_050_000, limit: null }
    ]
} as const;
const source = { ...makeSource(FinanceChatToolEnum.SPENDING_SUMMARY, '2025-11-01..2025-11-30', []), periods: [period], visual };
const tableSnapshot = { today: ASK_INPUT.today, baseCurrency: ASK_INPUT.baseCurrency, source };
const last = { question: 'Where did I spend money?', tableSnapshot };
const ask = (question: string, history: FinanceChatAskInterface['history'] = []) => ({ ...ASK_INPUT, question, history });
const runWithoutModel = (question: string, history: FinanceChatAskInterface['history'] = [last]) =>
    Effect.gen(function* () {
        const scripted = makeScriptedModel(() => Stream.empty);
        const events = yield* runAsk(scripted, [], ask(question, history));

        expect(scripted.requests).toEqual([]);

        return events;
    });

const savings = {
    kind: FinanceChatVisualKindEnum.SAVINGS,
    symbol: '€',
    summary: 'Actual savings (income minus spending)\nJun 1 – Nov 28, 2025 · EUR',
    points: [
        { date: '2025-10-01', label: 'October 2025', amount: -12_340_000, partial: false, formatted: '-€12.34' },
        { date: '2025-11-01', label: 'November 2025 (month to date)', amount: 0, partial: true, formatted: '€0.00' }
    ]
} as const;
const fullAnswer = [savings.summary, ...savings.points.map(point => `${point.label} · ${point.formatted}`)].join('\n');
const trend = makeFinanceToolDefinition(FinanceChatToolEnum.SPENDING_TREND, 'Trend', Schema.Struct({}), () =>
    Effect.gen(function* () {
        const request = yield* FinanceInsightRequest;

        expect(request).toEqual({ kind: FinanceInsightKindEnum.HISTORY, today: ASK_INPUT.today });

        return makeResult({
            insightScope: { kind: FinanceInsightKindEnum.HISTORY, today: ASK_INPUT.today, from: '2025-06-01', to: ASK_INPUT.today },
            insightText: fullAnswer,
            visual: savings
        });
    })
);

layer(TestDbLayer)('Finance chat tables', it => {
    it.effect.each([
        'Show my savings for the last six months in a table',
        'Покажи мої заощадження за останні 6 місяців у таблиці',
        'Zeig mir meine Ersparnisse für die letzten sechs Monate als Tabelle',
        'Montre-moi mon épargne sur les six derniers mois dans un tableau',
        'Muéstrame mis ahorros de los últimos seis meses en una tabla'
    ])('keeps verified savings rows and omits duplicate text for %s', question =>
        Effect.gen(function* () {
            const scripted = makeScriptedModel(() => Stream.empty);
            const events = yield* runAsk(scripted, [trend], ask(question));

            expect(scripted.requests).toEqual([]);
            expect(events).toHaveLength(3);
            expect(events[1]).toEqual({ type: FinanceChatEventEnum.TEXT_SNAPSHOT, text: savings.summary });
            expect(events[2]).toMatchObject({
                type: FinanceChatEventEnum.ANSWER_DONE,
                text: savings.summary,
                sources: [{ visual: savings, table: true }]
            });
        })
    );

    it.effect('recognizes the budget starter with a separate table instruction and preserves its own currency', () =>
        Effect.gen(function* () {
            const scripted = makeScriptedModel(() => Stream.empty);
            const budget = {
                kind: FinanceChatVisualKindEnum.AMOUNTS,
                symbol: '£',
                rows: [{ title: 'Food', amount: 25_000_000, limit: 50_000_000 }]
            } as const;
            const tool = makeFinanceToolDefinition(FinanceChatToolEnum.BUDGET_STATUS, 'Budget', Schema.Struct({}), () =>
                Effect.succeed(
                    makeResult({
                        budgetPace: BudgetPaceStatusEnum.ON_TRACK,
                        summary: [
                            { key: 'spent', value: '£25.00' },
                            { key: 'limit', value: '£50.00' },
                            { key: 'left', value: '£25.00' }
                        ],
                        periods: [period],
                        resolvedNames: ['Home', 'Food'],
                        visual: budget
                    })
                )
            );
            const events = yield* runAsk(scripted, [tool], ask('Am I on budget? Show it in a table.'));

            expect(scripted.requests).toEqual([]);
            expect(events.at(-1)).toMatchObject({ type: FinanceChatEventEnum.ANSWER_DONE, sources: [{ visual: budget, table: true }] });
            const snapshot = events.at(1);

            expect(snapshot).toMatchObject({
                type: FinanceChatEventEnum.TEXT_SNAPSHOT,
                text: `Category budget · Home · Food\n${windowLabel('en')} · £`
            });
        })
    );

    it.effect.each([
        { question: 'As a table', language: 'en', title: 'Budget' },
        { question: 'У таблиці', language: 'uk', title: 'Бюджет' },
        { question: 'Als Tabelle', language: 'de', title: 'Budget' },
        { question: 'Dans un tableau', language: 'fr', title: 'Budget' },
        { question: 'En una tabla', language: 'es', title: 'Presupuesto' }
    ])('distinguishes category limits from the entire budget for %s', ({ question, title, language }) =>
        Effect.gen(function* () {
            const scripted = makeScriptedModel(() => Stream.empty);
            const budget = {
                kind: FinanceChatVisualKindEnum.AMOUNTS,
                symbol: '$',
                other: { title: 'Other', amount: 400_000_000, limit: 400_000_000 },
                rows: [
                    { title: 'Home', amount: 1_000_000_000, limit: 3_200_000_000 },
                    { title: 'Food', amount: 600_000_000, limit: 2_800_000_000 }
                ]
            } as const;

            for (const [data, unit] of [
                [{ ...budget, currencyCode: 'USD' }, 'USD'],
                [budget, '$']
            ] as const) {
                const snapshot = {
                    ...tableSnapshot,
                    baseCurrency: 'USD',
                    source: { ...source, tool: FinanceChatToolEnum.BUDGET_STATUS, resolvedNames: ['Home'], visual: data }
                };
                const events = yield* runAsk(scripted, [], {
                    ...ask(question, [{ ...last, tableSnapshot: snapshot }]),
                    baseCurrency: 'USD',
                    baseCurrencySymbol: '$'
                });
                const answer = events.at(-1);

                expect(answer).toMatchObject({ type: FinanceChatEventEnum.ANSWER_DONE, sources: [{ visual: data, table: true }] });
                if (answer?.type === FinanceChatEventEnum.ANSWER_DONE) {
                    expect(answer.text).toBe(`${title} · Home\n${windowLabel(language)} · ${unit}`);
                }
            }
            expect(scripted.requests).toEqual([]);
        })
    );

    it.effect('keeps full text and chart by default', () =>
        Effect.gen(function* () {
            const scripted = makeScriptedModel(() => Stream.empty);
            const events = yield* runAsk(scripted, [trend], ask('Show my savings for the last six months'));
            const answer = events.at(-1);

            expect(answer).toMatchObject({ type: FinanceChatEventEnum.ANSWER_DONE, text: fullAnswer, sources: [{ visual: savings }] });
            if (answer?.type === FinanceChatEventEnum.ANSWER_DONE) {
                expect(answer.sources[0].table).toBeUndefined();
            }
        })
    );

    it.effect.each([
        'Show my spending by category this month in a table',
        'Table of my spending by category this month',
        'Покажи мої витрати за категоріями цього місяця в таблиці',
        'Zeig mir meine Ausgaben nach Kategorie diesen Monat als Tabelle',
        'Affiche mes dépenses par catégorie ce mois-ci sous forme de tableau',
        'Muéstrame mis gastos por categoría este mes en una tabla'
    ])('uses the exact checked breakdown for %s', question =>
        Effect.gen(function* () {
            const scripted = makeScriptedModel(() => Stream.empty);
            const tool = makeSpendingTool(({ groupBy, period: selected }) => {
                expect(groupBy).toBe('CATEGORY');
                expect(selected).toBe(FinancePeriodEnum.THIS_MONTH);

                return Effect.succeed(makeResult({ periods: [period], visual }));
            });
            const events = yield* runAsk(scripted, [tool], ask(question));

            expect(scripted.requests).toEqual([]);
            expect(events.at(-1)).toMatchObject({ type: FinanceChatEventEnum.ANSWER_DONE, sources: [{ table: true, visual }] });
        })
    );

    it.effect.each([
        'Put that in a table',
        'Can you put that in a table?',
        'As a table',
        'Show me a table',
        'Покажи це у вигляді таблиці',
        'Zeig das als Tabelle',
        'Mets ça dans un tableau',
        'Ponlo en una tabla'
    ])('uses only the previous verified snapshot without another lookup for %s', question =>
        Effect.gen(function* () {
            const events = yield* runWithoutModel(question);

            expect(events).toHaveLength(1);
            expect(events[0]).toMatchObject({ type: FinanceChatEventEnum.ANSWER_DONE, sources: [{ ...source, table: true }] });
        })
    );

    it.effect.each([
        { groupBy: FinanceGroupByEnum.MERCHANT, kind: SpendingKindEnum.INCOME, title: 'Income by merchant' },
        { groupBy: FinanceGroupByEnum.CATEGORY, kind: SpendingKindEnum.INCOME, title: 'Income by category' },
        { groupBy: FinanceGroupByEnum.MERCHANT, kind: SpendingKindEnum.EXPENSE, title: 'Spending by merchant' },
        { groupBy: FinanceGroupByEnum.CATEGORY, kind: SpendingKindEnum.EXPENSE, title: 'Spending by category' }
    ])('labels completed periods from the source scope for %s', ({ groupBy, kind, title }) =>
        Effect.gen(function* () {
            const scripted = makeScriptedModel(() => Stream.empty);
            const spendingScope = { groupBy, kind, monthStart: '2025-11-01', filter: null, categoryId: null, tagId: null, accountId: null };
            const today = '2025-12-01';
            const snapshot = {
                ...tableSnapshot,
                today,
                source: {
                    tool: source.tool,
                    resolvedNames: [],
                    resolvedPeriod: source.resolvedPeriod,
                    periods: [period],
                    visual,
                    spendingScope
                }
            };
            const events = yield* runAsk(scripted, [], { ...ask('As a table', [{ ...last, tableSnapshot: snapshot }]), today });

            expect(events).toMatchObject([
                { type: FinanceChatEventEnum.ANSWER_DONE, text: `${title}\n${windowLabel('en')} · EUR`, sources: [{ table: true }] }
            ]);
        })
    );

    it.effect('never revives a stale, missing, mismatched or empty snapshot', () =>
        Effect.gen(function* () {
            const scripted = makeScriptedModel(() => Stream.empty);
            const previous = (data: FinanceChatVisual) => ({
                ...last,
                tableSnapshot: { ...tableSnapshot, source: { ...source, visual: data } }
            });
            const question = 'Put that in a table';
            const original = ask(question, [last]);

            for (const input of [
                ask(question),
                ask(question, [last, { question: 'An unrelated question' }]),
                ask(question, [previous({ ...visual, rows: [] })]),
                ask(question, [previous(savings)]),
                { ...original, today: '2025-11-29' },
                { ...original, baseCurrency: 'GBP' },
                { ...original, baseCurrencySymbol: '$' }
            ]) {
                const events = yield* runAsk(scripted, [], input);

                expect(events).toEqual([
                    { type: FinanceChatEventEnum.ANSWER_DONE, text: FINANCE_TABLE_CLARIFICATION[LanguageEnum.EN], sources: [] }
                ]);
            }
            expect(scripted.requests).toEqual([]);
        })
    );

    it.effect.each([
        'What stood out in my spending last month in a table?',
        'Compare my spending in May and April in a table',
        'Show my spending by category this month excluding cash in a table',
        'Show my spending by category this month and last month in a table',
        'Show me a table of my savings for the last twelve months',
        'Put that in a table for groceries only',
        'Show my bills due next year in a table',
        'Show me a table of hypothetical savings for the last six months'
    ])('declines unsupported modifications locally for %s', question =>
        Effect.gen(function* () {
            const events = yield* runWithoutModel(question);

            expect(events).toEqual([
                { type: FinanceChatEventEnum.ANSWER_DONE, text: FINANCE_TABLE_CLARIFICATION[LanguageEnum.EN], sources: [] }
            ]);
        })
    );

    it.effect('keeps the verified answer when a table request has no chartable visual', () =>
        Effect.gen(function* () {
            const scripted = makeScriptedModel(() => Stream.empty);
            const partialSavingsText =
                'Actual savings (income minus spending)\nOctober 2025 · No activity recorded\nNovember 2025 · €10.00';
            const missingMonthTrend = makeFinanceToolDefinition(FinanceChatToolEnum.SPENDING_TREND, 'Trend', Schema.Struct({}), () =>
                Effect.gen(function* () {
                    const request = yield* FinanceInsightRequest;

                    if (request?.kind === FinanceInsightKindEnum.HISTORY) {
                        return makeResult({
                            insightScope: {
                                kind: FinanceInsightKindEnum.HISTORY,
                                today: ASK_INPUT.today,
                                from: '2025-06-01',
                                to: ASK_INPUT.today
                            },
                            insightText: partialSavingsText,
                            visual: null
                        });
                    }

                    return makeResult({
                        summary: [],
                        rows: [
                            [
                                { key: 'month', value: '2025-11' },
                                { key: 'spent', value: '€42.00' }
                            ]
                        ],
                        periods: [period],
                        resolvedPeriod: '2025-11-01..2025-11-30',
                        visual: null
                    });
                })
            );
            const singleMerchant = makeSpendingTool(() =>
                Effect.succeed(
                    makeResult({
                        summary: [
                            { key: 'kind', value: 'expense' },
                            { key: 'group_by', value: FinanceGroupByEnum.MERCHANT },
                            { key: 'total', value: '€15.00' }
                        ],
                        rows: [
                            [
                                { key: 'name', value: 'Starbucks' },
                                { key: 'amount', value: '€15.00' }
                            ]
                        ],
                        periods: [period],
                        resolvedPeriod: '2025-11-01..2025-11-30',
                        resolvedNames: ['Starbucks'],
                        visual: null
                    })
                )
            );

            const savingsEvents = yield* runAsk(scripted, [missingMonthTrend], ask('Show my savings for the last six months in a table'));
            const monthlyEvents = yield* runAsk(scripted, [missingMonthTrend], ask('Monthly spending in a table'));
            const merchantEvents = yield* runAsk(
                scripted,
                [singleMerchant],
                ask('How much did I spend at Starbucks this month in a table?')
            );

            expect(scripted.requests).toEqual([]);
            expect(savingsEvents.at(-1)).toMatchObject({
                type: FinanceChatEventEnum.ANSWER_DONE,
                text: partialSavingsText,
                sources: [{ tool: FinanceChatToolEnum.SPENDING_TREND, visual: null }]
            });
            expect(monthlyEvents.at(-1)).toMatchObject({
                type: FinanceChatEventEnum.ANSWER_DONE,
                sources: [{ tool: FinanceChatToolEnum.SPENDING_TREND, visual: null }]
            });
            expect(merchantEvents.at(-1)).toMatchObject({
                type: FinanceChatEventEnum.ANSWER_DONE,
                sources: [{ tool: FinanceChatToolEnum.SPENDING_SUMMARY, resolvedNames: ['Starbucks'], visual: null }]
            });
        })
    );

    it.effect.each([
        'Puis-je acheter un tableau à 500 € ?',
        'Combien ai-je dépensé pour un tableau ?',
        '¿Puedo comprar una tabla de surf de 500 €?',
        '¿Cuánto gasté en una tabla de surf?'
    ])('does not treat non-table nouns as table requests for %s', question =>
        Effect.sync(() => {
            expect(resolveFinanceTableRequest(ask(question), () => null)).toBeNull();
        })
    );

    it.effect.each([
        {
            change: 'Why am I saving less this month? Show it in a table.',
            cut: 'What if I cut spending on Restaurants & Cafes by 50%? Show it in a table.'
        },
        {
            change: 'Чому я цього місяця відкладаю менше? Покажи це в таблиці.',
            cut: 'Що, якщо я скорочу витрати на ресторани вдвічі? Покажи це в таблиці.'
        },
        {
            change: 'Warum spare ich diesen Monat weniger? Zeig das als Tabelle.',
            cut: 'Was wäre, wenn ich meine Ausgaben für Restaurants halbiere? Zeig das als Tabelle.'
        },
        {
            change: 'Pourquoi ai-je moins épargné ce mois-ci ? Mets ça dans un tableau.',
            cut: 'Et si je réduisais mes dépenses de restaurants de moitié ? Mets ça dans un tableau.'
        },
        {
            change: '¿Por qué ahorro menos este mes? Ponlo en una tabla.',
            cut: '¿Y si reduzco mis gastos en restaurantes en un 50 %? Ponlo en una tabla.'
        }
    ])('keeps the original question scope with a separate table instruction for %s', ({ change, cut }) =>
        Effect.sync(() => {
            expect(resolveFinanceTableRequest(ask(change), resolveFinanceInsight)).toMatchObject({
                tool: FinanceChatToolEnum.COMPARE_PERIODS,
                insight: { kind: FinanceInsightKindEnum.CHANGE }
            });
            expect(resolveFinanceTableRequest(ask(cut), resolveFinanceInsight)).toMatchObject({
                tool: FinanceChatToolEnum.SPENDING_SUMMARY,
                insight: { kind: FinanceInsightKindEnum.CUT, percent: 50 }
            });
        })
    );

    it.effect('keeps a furniture purchase on the ordinary path and private snapshot labels out of the model prompt', () =>
        Effect.gen(function* () {
            const scripted = makeScriptedModel(() => Stream.empty);
            const question = 'Can I afford a $500 table?';

            yield* runAsk(scripted, [], ask(question, [last]));
            expect(scripted.requests).toHaveLength(1);
            expect(scripted.requests[0].question).toBe(`Earlier in this chat:\nUser: ${last.question}\n\nNew question: ${question}`);
        })
    );

    it.effect.each([
        { question: 'Show my budget in a table', tool: FinanceChatToolEnum.BUDGET_STATUS },
        { question: 'Покажи мій бюджет у таблиці', tool: FinanceChatToolEnum.BUDGET_STATUS },
        { question: 'Zeig mir mein Budget als Tabelle', tool: FinanceChatToolEnum.BUDGET_STATUS },
        { question: 'Montre-moi mon budget dans un tableau', tool: FinanceChatToolEnum.BUDGET_STATUS },
        { question: 'Muéstrame mi presupuesto en una tabla', tool: FinanceChatToolEnum.BUDGET_STATUS },
        { question: 'Покажи майбутні рахунки у таблиці', tool: FinanceChatToolEnum.RECURRING_CHARGES },
        { question: 'Zeig mir meine fälligen Rechnungen als Tabelle', tool: FinanceChatToolEnum.RECURRING_CHARGES },
        { question: 'Affiche mes factures à venir dans un tableau', tool: FinanceChatToolEnum.RECURRING_CHARGES },
        { question: 'Muéstrame mis próximas facturas en una tabla', tool: FinanceChatToolEnum.RECURRING_CHARGES },
        { question: 'Show my upcoming bills in a table', tool: FinanceChatToolEnum.RECURRING_CHARGES },
        { question: 'Monthly spending in a table', tool: FinanceChatToolEnum.SPENDING_TREND },
        { question: 'Show my spending by month in a table', tool: FinanceChatToolEnum.SPENDING_TREND }
    ])('chooses the requested breakdown for %s', ({ question, tool }) =>
        Effect.sync(() => {
            expect(resolveFinanceTableRequest(ask(question), () => null)).toMatchObject({ tool, parameters: {} });
        })
    );
});
