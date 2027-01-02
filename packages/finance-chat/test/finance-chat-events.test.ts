import { BudgetPaceStatusEnum } from '@budgie/budget';
import { Db, DbError, LanguageEnum } from '@budgie/contracts';
import { expect, layer } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';
import * as Stream from 'effect/Stream';

import { FINANCE_INSIGHT_CLARIFICATION } from '../src/engine/constant/finance-insight-clarification.constant';
import { FinanceInsightRequest } from '../src/engine/constant/finance-insight-request.constant';
import { FinanceChatEventEnum } from '../src/engine/enum/finance-chat-event.enum';
import { FinanceChatToolEnum } from '../src/engine/enum/finance-chat-tool.enum';
import { FinanceChatVisualKindEnum } from '../src/engine/enum/finance-chat-visual-kind.enum';
import { FinanceInsightKindEnum } from '../src/engine/enum/finance-insight-kind.enum';
import { ChatContextExceededError } from '../src/engine/error/chat-context-exceeded.error';
import { makeFinanceToolDefinition } from '../src/engine/utils/make-finance-tool-definition.util';

import {
    ASK_INPUT,
    makeScriptedModel,
    makeSource,
    makeToolCallingRespond,
    runAsk,
    runAskFailure,
    runToolCalls,
    textSnapshot,
    VALID_CALL
} from './harness/finance-chat-harness';
import { INVALID_SPENDING_ARGUMENTS, makeResult, makeSpendingTool, RECURRING_TOOL, SPENDING_TOOL } from './harness/finance-tool-fixture';
import { TestDbLayer } from './test-context';

import type { FinanceToolResultInterface } from '../src/engine/interface/finance-tool-result.interface';

const runBudgetStarter = (question: string, result: FinanceToolResultInterface) =>
    Effect.gen(function* () {
        const tool = makeFinanceToolDefinition(FinanceChatToolEnum.BUDGET_STATUS, 'Budget', Schema.Struct({}), () =>
            Effect.succeed(result)
        );
        const scripted = makeScriptedModel(() => Stream.empty);
        const events = yield* runAsk(scripted, [tool, RECURRING_TOOL], { ...ASK_INPUT, question });

        expect(scripted.requests).toEqual([]);

        return events;
    });

layer(TestDbLayer)('FinanceChatService events', it => {
    it.effect('never replaces missing direct savings text with a broader trend or model answer', () =>
        Effect.gen(function* () {
            const tool = makeFinanceToolDefinition(FinanceChatToolEnum.SPENDING_TREND, 'Trend', Schema.Struct({}), () =>
                Effect.gen(function* () {
                    const insightRequest = yield* FinanceInsightRequest;

                    expect(insightRequest).toEqual({ kind: FinanceInsightKindEnum.HISTORY, today: ASK_INPUT.today });

                    return makeResult();
                })
            );
            const scripted = makeScriptedModel(() => Stream.empty);
            const events = yield* runAsk(scripted, [tool], { ...ASK_INPUT, question: 'Show my savings over the last six months' });

            expect(scripted.requests).toEqual([]);
            expect(events).toEqual([
                { type: FinanceChatEventEnum.TOOL_STARTED, tool: tool.name, insightKind: FinanceInsightKindEnum.HISTORY },
                { type: FinanceChatEventEnum.ANSWER_DONE, sources: [], text: FINANCE_INSIGHT_CLARIFICATION[LanguageEnum.EN] }
            ]);
            const outerRequest = yield* FinanceInsightRequest;

            expect(outerRequest).toBeNull();
        })
    );

    it.effect('asks for a complete scenario before invoking any tool or model', () =>
        Effect.gen(function* () {
            const scripted = makeScriptedModel(() => Stream.empty);
            const events = yield* runAsk(scripted, [], { ...ASK_INPUT, question: 'What if I cut restaurants by a third?' });

            expect(scripted.requests).toEqual([]);
            expect(events).toEqual([
                { type: FinanceChatEventEnum.ANSWER_DONE, sources: [], text: FINANCE_INSIGHT_CLARIFICATION[LanguageEnum.EN] }
            ]);
        })
    );

    it.effect('ends on the first breakdown and attaches only its matching visual', () =>
        Effect.gen(function* () {
            const tool = makeSpendingTool(({ groupBy }) =>
                Effect.succeed(
                    makeResult({
                        summary: [
                            { key: 'kind', value: 'expense' },
                            { key: 'total', value: '€72.00' }
                        ],
                        rows: [
                            [
                                { key: 'name', value: groupBy === 'MERCHANT' ? '7-Eleven' : 'Food' },
                                { key: 'amount', value: '€72.00' }
                            ]
                        ],
                        visual: {
                            kind: FinanceChatVisualKindEnum.AMOUNTS,
                            symbol: '€',
                            rows: [{ title: groupBy === 'MERCHANT' ? '7-Eleven' : 'Food', amount: 72_000_000, limit: null }]
                        }
                    })
                )
            );
            const calls = [{ name: VALID_CALL.name, argumentsJson: '{"period":"LAST_MONTH","groupBy":"MERCHANT"}' }, VALID_CALL];
            const scripted = makeScriptedModel((_request, executeTool) =>
                Stream.make(textSnapshot('Buy it now. You will have €999. <think>yes</think>')).pipe(
                    Stream.concat(runToolCalls(calls, executeTool, []))
                )
            );
            const events = yield* runAsk(scripted, [tool]);
            const [, snapshot] = events;

            expect(events).toHaveLength(3);
            expect(events[0]).toEqual({ type: FinanceChatEventEnum.TOOL_STARTED, tool: FinanceChatToolEnum.SPENDING_SUMMARY });
            expect(snapshot).toMatchObject({ type: FinanceChatEventEnum.TEXT_SNAPSHOT });

            if (snapshot.type === FinanceChatEventEnum.TEXT_SNAPSHOT) {
                expect(snapshot.text).toContain('72.00');
                expect(snapshot.text).toContain('7-Eleven');
                expect(snapshot.text).not.toMatch(/Buy|999|think|Food/u);
                expect(events[2]).toMatchObject({
                    type: FinanceChatEventEnum.ANSWER_DONE,
                    text: snapshot.text,
                    sources: [{ tool: FinanceChatToolEnum.SPENDING_SUMMARY, visual: { rows: [{ title: '7-Eleven' }] } }]
                });
            }
        })
    );

    it.effect.each([
        { question: 'Am I on budget?', language: 'en', start: 'You’re on track' },
        { question: 'Чи вкладаюся я в бюджет?', language: 'uk', start: 'За прогнозом ви' },
        { question: 'Чи вкладаюсь я в бюджет?', language: 'uk', start: 'За прогнозом ви' },
        { question: 'Liege ich im Budget?', language: 'de', start: 'Du bleibst' },
        { question: 'Suis-je dans mon budget ?', language: 'fr', start: 'Vous restez' },
        { question: '¿Estoy dentro del presupuesto?', language: 'es', start: 'Según la previsión' }
    ])('answers the starter in the question language without the model: %s', ({ question, language, start }) =>
        Effect.gen(function* () {
            const visual = {
                kind: FinanceChatVisualKindEnum.AMOUNTS,
                symbol: '$',
                rows: [{ title: 'Main', amount: 150_000_000, limit: 1_000_000_000 }]
            } as const;
            const result = makeResult({
                budgetPace: BudgetPaceStatusEnum.ON_TRACK,
                summary: [
                    { key: 'spent', value: '$150.00' },
                    { key: 'limit', value: '$1,000.00' },
                    { key: 'left', value: '$739.74' },
                    { key: 'can_spend_per_day', value: '$246.58' }
                ],
                resolvedNames: ['Main'],
                visual
            });
            const events = yield* runBudgetStarter(question, result);

            expect(events[0]).toEqual({ type: FinanceChatEventEnum.TOOL_STARTED, tool: FinanceChatToolEnum.BUDGET_STATUS });
            const [, snapshot] = events;

            expect(snapshot.type).toBe(FinanceChatEventEnum.TEXT_SNAPSHOT);

            if (snapshot.type === FinanceChatEventEnum.TEXT_SNAPSHOT) {
                expect(snapshot.text.startsWith(start)).toBe(true);
                const digits = new Intl.NumberFormat(language, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

                expect(snapshot.text).toContain(`$${digits.format(150)}`);
                expect(snapshot.text).toContain(`$${digits.format(1000)}`);
                expect(snapshot.text).toContain(`$${digits.format(739.74)}`);
                expect(snapshot.text).not.toContain(`$${digits.format(246.58)}`);
                expect(events[2]).toEqual({
                    type: FinanceChatEventEnum.ANSWER_DONE,
                    text: snapshot.text,
                    sources: [{ ...makeSource(FinanceChatToolEnum.BUDGET_STATUS, '2025-10', ['Main']), visual }]
                });
            }
        })
    );

    it.effect.each([
        { status: BudgetPaceStatusEnum.TOO_EARLY, verdict: 'You’re within budget so far, but it’s too early for a forecast.' },
        { status: BudgetPaceStatusEnum.AHEAD, verdict: 'At this pace, you’re projected to go €25.20 over budget.' },
        { status: BudgetPaceStatusEnum.OVER, verdict: 'You’re €15.00 over budget.' }
    ])('distinguishes actual and projected budget status: %s', ({ status, verdict }) =>
        Effect.gen(function* () {
            const isOver = status === BudgetPaceStatusEnum.OVER;
            const spent = isOver ? '€115.00' : '€75.00';
            const left = isOver ? '-€15.00' : '€25.00';
            const balance = isOver ? '' : ' You have €25.00 left.';
            const result = makeResult({
                budgetPace: status,
                summary: [
                    { key: 'spent', value: spent },
                    { key: 'limit', value: '€100.00' },
                    { key: 'left', value: left },
                    { key: 'projected_over', value: '€25.20' }
                ]
            });
            const events = yield* runBudgetStarter('Am I over budget?', result);

            expect(events.at(-1)).toMatchObject({
                type: FinanceChatEventEnum.ANSWER_DONE,
                text: `${verdict} You’ve spent ${spent} of €100.00.${balance}`,
                sources: [{ tool: FinanceChatToolEnum.BUDGET_STATUS }]
            });
        })
    );

    it.effect('distinguishes actual spending from the expected shortfall when it is too early for a pace forecast', () =>
        Effect.gen(function* () {
            const result = makeResult({
                budgetPace: BudgetPaceStatusEnum.TOO_EARLY,
                summary: [
                    { key: 'spent', value: '$1,607.07' },
                    { key: 'limit', value: '$2,200.00' },
                    { key: 'upcoming', value: '$2,399.66' },
                    { key: 'left', value: '-$1,806.73' }
                ],
                periods: [{ from: new Date(2027, 0, 1), to: new Date(2027, 0, 31) }]
            });
            const events = yield* runBudgetStarter('Am I on budget?', result);

            expect(events.at(-1)).toMatchObject({
                type: FinanceChatEventEnum.ANSWER_DONE,
                text: 'With $2,399.66 in expected bills, you’d be $1,806.73 over budget by January 31. You’ve spent $1,607.07 of $2,200.00.',
                sources: [{ tool: FinanceChatToolEnum.BUDGET_STATUS }]
            });
        })
    );

    it.effect('explains a missing main budget without inventing a source or a forecast', () =>
        Effect.gen(function* () {
            const events = yield* runBudgetStarter(
                'How is my budget doing?',
                makeResult({
                    summary: [],
                    resolvedPeriod: null,
                    note: 'NO_BUDGET_CONFIGURED'
                })
            );

            expect(events.at(-1)).toEqual({
                type: FinanceChatEventEnum.ANSWER_DONE,
                text: 'There’s no active main budget to check.',
                sources: []
            });
        })
    );

    it.effect('falls back if the budget projection is missing required fields', () =>
        Effect.gen(function* () {
            const events = yield* runBudgetStarter('Am I on budget?', makeResult({ budgetPace: BudgetPaceStatusEnum.AHEAD }));

            expect(events.at(-1)).toEqual({ type: FinanceChatEventEnum.ANSWER_FALLBACK });
        })
    );

    it.effect('leaves custom budget questions available to the model', () =>
        Effect.gen(function* () {
            const scripted = makeScriptedModel(() => Stream.empty);

            yield* runAsk(scripted, [RECURRING_TOOL], { ...ASK_INPUT, question: 'Am I on budget for my holiday?' });

            expect(scripted.requests).toHaveLength(1);
        })
    );

    it.effect.each(['Buy it now.', 'You have €500.', '<tool_call>{}</tool_call>', 'Which budget?'])(
        'discards every model snapshot and falls back without a lookup: %s',
        answer =>
            Effect.gen(function* () {
                const scripted = makeScriptedModel(() => Stream.make(textSnapshot(answer)));

                expect(yield* runAsk(scripted, [])).toEqual([{ type: FinanceChatEventEnum.ANSWER_FALLBACK }]);
            })
    );

    it.effect('rejects invented or foreign prices before a tool computes a scenario, then accepts a local amount', () =>
        Effect.gen(function* () {
            const outputs: string[] = [];
            const prices: number[] = [];
            const tool = makeFinanceToolDefinition(
                FinanceChatToolEnum.MONEY_CHECK,
                'Price',
                Schema.Struct({ price: Schema.Finite }),
                args =>
                    Effect.sync(() => {
                        prices.push(args.price);

                        return makeResult({ summary: [{ key: 'price', value: `€${args.price}` }] });
                    })
            );
            const calls = [100, 200, 1500].map(price => ({ name: FinanceChatToolEnum.MONEY_CHECK, argumentsJson: `{"price":${price}}` }));
            const scripted = makeScriptedModel(makeToolCallingRespond(calls, outputs));
            yield* runAsk(scripted, [tool], {
                ...ASK_INPUT,
                question: 'What about 1.500,00 €?',
                history: [{ question: 'What about €200?' }]
            });

            expect(outputs[0]).toContain('Invalid arguments');
            expect(outputs[1]).toContain('Invalid arguments');
            expect(outputs).toHaveLength(2);
            expect(prices).toEqual([1500]);
        })
    );

    it.effect('clarifies a foreign purchase price before an unrelated balance lookup can start', () =>
        Effect.gen(function* () {
            const purchase = makeFinanceToolDefinition(
                FinanceChatToolEnum.MONEY_CHECK,
                'Price',
                Schema.Struct({ price: Schema.Finite }),
                () => Effect.die(new Error('A foreign price must not reach the purchase query'))
            );
            const balances = makeFinanceToolDefinition(FinanceChatToolEnum.ACCOUNT_BALANCES, 'Balances', Schema.Struct({}), () =>
                Effect.die(new Error('A rejected purchase must not read account balances'))
            );
            const calls = [
                { name: purchase.name, argumentsJson: '{"price":900}' },
                { name: balances.name, argumentsJson: '{}' }
            ];
            const scripted = makeScriptedModel(makeToolCallingRespond(calls, []));
            const events = yield* runAsk(scripted, [purchase, balances], {
                ...ASK_INPUT,
                question: 'Can I afford a $900 phone?',
                baseCurrencySymbol: '€'
            });

            const [started, done] = events;

            expect(events).toHaveLength(2);
            expect(started).toEqual({ type: FinanceChatEventEnum.TOOL_STARTED, tool: purchase.name });
            expect(done).toMatchObject({ type: FinanceChatEventEnum.ANSWER_DONE, sources: [] });

            if (done.type === FinanceChatEventEnum.ANSWER_DONE) {
                expect(done.text).toContain('Enter full amounts in EUR');
            }
        })
    );

    it.effect('allows another tool after a schema error without a rejected scenario', () =>
        Effect.gen(function* () {
            const recurring = makeFinanceToolDefinition(FinanceChatToolEnum.RECURRING_CHARGES, 'Bills', Schema.Struct({}), () =>
                Effect.succeed(makeResult({ summary: [{ key: 'monthly_total', value: '€45' }], resolvedPeriod: null }))
            );
            const calls = [
                { name: SPENDING_TOOL.name, argumentsJson: INVALID_SPENDING_ARGUMENTS },
                { name: recurring.name, argumentsJson: '{}' }
            ];
            const outputs: string[] = [];
            const scripted = makeScriptedModel(makeToolCallingRespond(calls, outputs));
            const events = yield* runAsk(scripted, [SPENDING_TOOL, recurring], { ...ASK_INPUT, question: 'My subscriptions?' });

            expect(outputs[0]).toContain('Invalid arguments');
            expect(events.at(-1)).toMatchObject({ type: FinanceChatEventEnum.ANSWER_DONE, sources: [{ tool: recurring.name }] });
        })
    );

    it.effect('checks the displayed currency symbol against the selected instrument', () =>
        Effect.gen(function* () {
            const tool = makeFinanceToolDefinition(FinanceChatToolEnum.MONEY_CHECK, 'Price', Schema.Struct({ price: Schema.Finite }), () =>
                Effect.succeed(makeResult({ summary: [{ key: 'price', value: '¥500' }] }))
            );
            const call = { name: tool.name, argumentsJson: '{"price":500}' };
            const scripted = makeScriptedModel(makeToolCallingRespond([call], []));
            const events = yield* runAsk(scripted, [tool], {
                ...ASK_INPUT,
                question: 'Can I afford ¥500?',
                baseCurrency: 'CNY',
                baseCurrencySymbol: '¥'
            });

            expect(events.at(-1)).toMatchObject({ type: FinanceChatEventEnum.ANSWER_DONE, sources: [{ tool: tool.name }] });
        })
    );

    it.effect('asks to omit the model number when the price is ambiguous', () =>
        Effect.gen(function* () {
            const tool = makeFinanceToolDefinition(FinanceChatToolEnum.MONEY_CHECK, 'Price', Schema.Struct({ price: Schema.Finite }), () =>
                Effect.die(new Error('An ambiguous price must not reach the balance query'))
            );
            const call = { name: tool.name, argumentsJson: '{"price":900}' };
            const scripted = makeScriptedModel(makeToolCallingRespond([call], []));
            const events = yield* runAsk(scripted, [tool], { ...ASK_INPUT, question: 'Can I afford an iPhone 17 for €900?' });

            expect(events.at(-1)).toEqual({
                type: FinanceChatEventEnum.ANSWER_DONE,
                text: 'Enter full amounts in EUR. For purchases, give a one-time price. Omit unrelated numbers like model numbers. Give any savings deadline in whole months.',
                sources: []
            });
        })
    );

    it.effect('keeps a fabricated savings period from redirecting a context retry to recurring charges', () =>
        Effect.gen(function* () {
            const outputs: string[] = [];
            const tool = makeFinanceToolDefinition(
                FinanceChatToolEnum.SAVINGS_PLAN,
                'Savings',
                Schema.Struct({ target: Schema.Finite, months: Schema.Finite }),
                () => Effect.succeed(makeResult({ summary: [{ key: 'saved_per_month', value: '€100' }] }))
            );
            const call = { name: FinanceChatToolEnum.SAVINGS_PLAN, argumentsJson: '{"target":1200,"months":12}' };
            const scripted = makeScriptedModel((_request, executeTool, attempt) =>
                attempt === 1
                    ? runToolCalls([call], executeTool, outputs).pipe(Stream.concat(Stream.fail(ChatContextExceededError.make())))
                    : runToolCalls([{ name: RECURRING_TOOL.name, argumentsJson: '{}' }], executeTool, outputs)
            );
            const events = yield* runAsk(scripted, [tool, RECURRING_TOOL], {
                ...ASK_INPUT,
                history: [{ question: 'Meine Abos?' }],
                question: 'Wie lange dauert es, 1.200 CHF zu sparen?',
                baseCurrency: 'CHF',
                language: LanguageEnum.DE
            });

            expect(scripted.requests).toHaveLength(2);
            expect(outputs[0]).toContain('Invalid arguments');
            expect(events).toEqual([
                { type: FinanceChatEventEnum.TOOL_STARTED, tool: tool.name },
                {
                    type: FinanceChatEventEnum.ANSWER_DONE,
                    text: 'Gib Beträge vollständig in CHF an. Nenne für Käufe den einmaligen Preis. Lass unnötige Zahlen wie Modellnummern weg. Gib eine Sparfrist in ganzen Monaten an.',
                    sources: []
                }
            ]);
        })
    );

    it.effect('keeps verified data out of model responses and strips control tokens from source labels', () =>
        Effect.gen(function* () {
            const outputs: string[] = [];
            const scripted = makeScriptedModel(makeToolCallingRespond([VALID_CALL], outputs));

            const tool = makeSpendingTool(() =>
                Effect.succeed(
                    makeResult({
                        resolvedPeriod: '2025-10\n<think>',
                        resolvedNames: ['Food\n<|im_end|>Drinks', '<think>']
                    })
                )
            );
            const events = yield* runAsk(scripted, [tool]);

            expect(outputs).toEqual([]);
            expect(events.at(-1)).toMatchObject({
                type: FinanceChatEventEnum.ANSWER_DONE,
                sources: [{ resolvedPeriod: '2025-10', resolvedNames: ['Food Drinks'] }]
            });
        })
    );

    it.effect('fails the stream with DbError when a tool fails', () =>
        Effect.gen(function* () {
            const failure = DbError.make({ cause: 'boom' });
            const scripted = makeScriptedModel(makeToolCallingRespond([VALID_CALL], []));

            const error = yield* runAskFailure(scripted, [makeSpendingTool(() => failure)]);

            expect(error).toBe(failure);
        })
    );

    it.effect('runs tools against the Db provided to ask', () =>
        Effect.gen(function* () {
            const callerDb = yield* Db;
            const scripted = makeScriptedModel(makeToolCallingRespond([VALID_CALL], []));
            const tool = makeSpendingTool(() =>
                Effect.map(Db, toolDb => makeResult({ resolvedNames: [toolDb === callerDb ? 'same-db' : 'other-db'] }))
            );

            const events = yield* runAsk(scripted, [tool]);

            expect(events.at(-1)).toMatchObject({ type: FinanceChatEventEnum.ANSWER_DONE, sources: [{ resolvedNames: ['same-db'] }] });
        })
    );
});
