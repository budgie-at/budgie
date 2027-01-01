import { BudgetPaceStatusEnum } from '@budgie/budget';
import { Db, DbError } from '@budgie/contracts';
import { expect, layer } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';
import * as Stream from 'effect/Stream';

import { FinanceChatEventEnum } from '../src/engine/enum/finance-chat-event.enum';
import { FinanceChatToolEnum } from '../src/engine/enum/finance-chat-tool.enum';
import { FinanceChatVisualKindEnum } from '../src/engine/enum/finance-chat-visual-kind.enum';
import { makeFinanceToolDefinition } from '../src/engine/utils/make-finance-tool-definition.util';

import {
    answerDone,
    ASK_INPUT,
    makeScriptedModel,
    makeSource,
    makeToolCallingRespond,
    runAsk,
    runAskFailure,
    textSnapshot,
    VALID_CALL
} from './harness/finance-chat-harness';
import { makeResult, makeSpendingTool, RECURRING_TOOL } from './harness/finance-tool-fixture';
import { TestDbLayer } from './test-context';

import type { FinanceToolResultInterface } from '../src/engine/interface/finance-tool-result.interface';

const runBudgetStarter = (question: string, result: FinanceToolResultInterface) =>
    Effect.gen(function* () {
        const tool = makeFinanceToolDefinition(FinanceChatToolEnum.BUDGET_STATUS, 'Budget', Schema.Struct({}), () => Effect.succeed(result));
        const scripted = makeScriptedModel(() => Stream.make(answerDone('You spend $246.58 per day.')));
        const events = yield* runAsk(scripted, [tool, RECURRING_TOOL], { ...ASK_INPUT, question });

        expect(scripted.requests).toEqual([]);

        return events;
    });

const runValidCallAnswer = (answer: string) =>
    runAsk(makeScriptedModel(makeToolCallingRespond([VALID_CALL], answer, [])), [makeSpendingTool(() => Effect.succeed(makeResult()))]);

const expectFallbackAfterValidCall = (answer: string) =>
    Effect.map(runValidCallAnswer(answer), events => {
        expect(events.at(-1)).toEqual({ type: FinanceChatEventEnum.ANSWER_FALLBACK });
    });

const expectAnswerDoneAfterValidCall = (answer: string, expectedText: string) =>
    Effect.map(runValidCallAnswer(answer), events => {
        expect(events.at(-1)).toMatchObject({ type: FinanceChatEventEnum.ANSWER_DONE, text: expectedText });
    });

layer(TestDbLayer)('FinanceChatService events', it => {
    it.effect('emits typed tool starts, the snapshot and the answer with the sources of every tool that ran', () =>
        Effect.gen(function* () {
            const outputs: string[] = [];
            const tools = [
                makeSpendingTool(() => Effect.succeed(makeResult({ resolvedPeriod: '2025-10', resolvedNames: ['Food'] }))),
                RECURRING_TOOL
            ];
            const scripted = makeScriptedModel(
                makeToolCallingRespond([VALID_CALL, { name: 'RECURRING_CHARGES', argumentsJson: '{}' }], 'You spent 1,234.50 €', outputs)
            );

            const events = yield* runAsk(scripted, tools);

            expect(events).toEqual([
                { type: FinanceChatEventEnum.TOOL_STARTED, tool: FinanceChatToolEnum.SPENDING_SUMMARY },
                { type: FinanceChatEventEnum.TOOL_STARTED, tool: FinanceChatToolEnum.RECURRING_CHARGES },
                { type: FinanceChatEventEnum.TEXT_SNAPSHOT, text: 'You spent 1,234.50 €' },
                {
                    type: FinanceChatEventEnum.ANSWER_DONE,
                    text: 'You spent 1,234.50 €',
                    sources: [
                        makeSource(FinanceChatToolEnum.SPENDING_SUMMARY, '2025-10', ['Food']),
                        makeSource(FinanceChatToolEnum.RECURRING_CHARGES, null, [])
                    ]
                }
            ]);
        })
    );

    it.effect.each([
        { question: 'Am I on budget?', language: 'en', start: 'You’re on track' },
        { question: 'Чи вкладаюся я в бюджет?', language: 'uk', start: 'За прогнозом ви' },
        { question: 'Чи вкладаюсь я в бюджет?', language: 'uk', start: 'За прогнозом ви' },
        { question: 'Liege ich im Budget?', language: 'de', start: 'Du bleibst' },
        { question: 'Suis-je dans mon budget ?', language: 'fr', start: 'Tu restes' },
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
            const snapshot = events[1];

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
        { status: BudgetPaceStatusEnum.OVER, verdict: 'You’re already over budget.' }
    ])('distinguishes actual and projected budget status: %s', ({ status, verdict }) =>
        Effect.gen(function* () {
            const isOver = status === BudgetPaceStatusEnum.OVER;
            const spent = isOver ? '€115.00' : '€75.00';
            const left = isOver ? '-€15.00' : '€25.00';
            const balance = isOver ? 'You’re €15.00 short.' : 'You have €25.00 left.';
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

            expect(events.at(-1)).toMatchObject(
                answerDone(`${verdict} You’ve spent ${spent} of €100.00. ${balance}`)
            );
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

            expect(events.at(-1)).toMatchObject(
                answerDone('You’ve spent $1,607.07 of $2,200.00. With $2,399.66 in expected bills, you’re $1,806.73 short through January 31.')
            );
        })
    );

    it.effect('explains a missing main budget without inventing a source or a forecast', () =>
        Effect.gen(function* () {
            const events = yield* runBudgetStarter('How is my budget doing?', makeResult({
                summary: [],
                resolvedPeriod: null,
                note: 'NO_BUDGET_CONFIGURED'
            }));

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
            const scripted = makeScriptedModel(() => Stream.make(answerDone('Which budget?')));

            yield* runAsk(scripted, [RECURRING_TOOL], { ...ASK_INPUT, question: 'Am I on budget for my holiday?' });

            expect(scripted.requests).toHaveLength(1);
        })
    );

    it.effect('excludes the question, history, today, labels, row numbers and date fragments from answer evidence', () =>
        Effect.gen(function* () {
            const tool = makeSpendingTool(() => Effect.succeed(makeResult({ rows: [[{ key: 'title', value: '€999' }]] })));
            const answer = '€999. €200. €300. €400. €10. 1. 28. Total €1,234.50 today.';
            const scripted = makeScriptedModel(makeToolCallingRespond([VALID_CALL], answer, []));
            const events = yield* runAsk(scripted, [tool], {
                ...ASK_INPUT,
                question: 'Did I spend €200?',
                history: [{ question: '€300?', answer: '€400.' }]
            });

            expect(events.slice(1)).toMatchObject([
                textSnapshot('Total €1,234.50 today.'),
                answerDone('Total €1,234.50 today.')
            ]);
        })
    );

    it.effect('rejects invented or foreign prices before a tool computes a scenario, then accepts a local amount', () =>
        Effect.gen(function* () {
            const outputs: string[] = [];
            const tool = makeFinanceToolDefinition(FinanceChatToolEnum.MONEY_CHECK, 'Price', Schema.Struct({ price: Schema.Number }), args =>
                Effect.succeed(makeResult({ summary: [{ key: 'price', value: `€${args.price}` }] }))
            );
            const calls = [100, 200, 1500].map(price => ({ name: FinanceChatToolEnum.MONEY_CHECK, argumentsJson: `{"price":${price}}` }));
            const scripted = makeScriptedModel(makeToolCallingRespond(calls, 'Price: €1,500.', outputs));
            const events = yield* runAsk(scripted, [tool], {
                ...ASK_INPUT,
                question: 'What about 1.500,00 €?',
                history: [{ question: 'What about $200?', answer: '€100.' }]
            });

            expect(outputs[0]).toContain('Invalid arguments');
            expect(outputs[1]).toContain('Invalid arguments');
            expect(outputs[2]).toContain('price: €1500');
            expect(events.at(-1)).toMatchObject(answerDone('Price: €1,500.'));
        })
    );

    it.effect('rejects a fabricated savings period and suppresses the unsupported result', () =>
        Effect.gen(function* () {
            const outputs: string[] = [];
            const tool = makeFinanceToolDefinition(
                FinanceChatToolEnum.SAVINGS_PLAN,
                'Savings',
                Schema.Struct({ target: Schema.Number, months: Schema.Number }),
                () => Effect.succeed(makeResult({ summary: [{ key: 'saved_per_month', value: '€100' }] }))
            );
            const call = { name: FinanceChatToolEnum.SAVINGS_PLAN, argumentsJson: '{"target":1200,"months":12}' };
            const scripted = makeScriptedModel(makeToolCallingRespond([call], 'Save €100 a month.', outputs));
            const events = yield* runAsk(scripted, [tool], { ...ASK_INPUT, question: 'How long to save €1,200?' });

            expect(outputs[0]).toContain('Invalid arguments');
            expect(events.slice(1)).toEqual([textSnapshot(''), { type: FinanceChatEventEnum.ANSWER_FALLBACK }]);
        })
    );

    it.effect('answers without sources when no tool ran', () =>
        Effect.gen(function* () {
            const scripted = makeScriptedModel(makeToolCallingRespond([], 'I can look up spending, budgets and balances.', []));

            const events = yield* runAsk(scripted, []);

            expect(events.at(-1)).toEqual({
                type: FinanceChatEventEnum.ANSWER_DONE,
                text: 'I can look up spending, budgets and balances.',
                sources: []
            });
        })
    );

    it.effect('falls back when the answer has digits but no tool ran', () =>
        Effect.gen(function* () {
            const scripted = makeScriptedModel(makeToolCallingRespond([], 'You spent 1,234.50 € on food.', []));

            const events = yield* runAsk(scripted, []);

            expect(events).toEqual([
                { type: FinanceChatEventEnum.TEXT_SNAPSHOT, text: '' },
                { type: FinanceChatEventEnum.ANSWER_FALLBACK }
            ]);
        })
    );

    it.effect('falls back when the answer has digits and every tool call was rejected', () =>
        Effect.gen(function* () {
            const scripted = makeScriptedModel(
                makeToolCallingRespond([{ name: 'GET_SPENDING', argumentsJson: '{}' }], 'You spent 4,320 UAH on food in June.', [])
            );

            const events = yield* runAsk(scripted, [RECURRING_TOOL]);

            expect(events.at(-1)).toEqual({ type: FinanceChatEventEnum.ANSWER_FALLBACK });
        })
    );

    it.effect('keeps a clarification without digits when no tool ran', () =>
        Effect.gen(function* () {
            const scripted = makeScriptedModel(makeToolCallingRespond([], 'Which account do you mean?', []));

            const events = yield* runAsk(scripted, []);

            expect(events.at(-1)).toMatchObject({ type: FinanceChatEventEnum.ANSWER_DONE, text: 'Which account do you mean?' });
        })
    );

    it.effect('strips echoed source footers and lists a repeated tool once', () =>
        Effect.gen(function* () {
            const tool = makeSpendingTool(() => Effect.succeed(makeResult({ resolvedPeriod: '2025-10', resolvedNames: ['Food'] })));
            const scripted = makeScriptedModel(
                makeToolCallingRespond([VALID_CALL, VALID_CALL], 'You spent 1,234.50 € [SPENDING_SUMMARY period=2025-10]', [])
            );

            const events = yield* runAsk(scripted, [tool]);

            expect(events.at(-1)).toEqual({
                type: FinanceChatEventEnum.ANSWER_DONE,
                text: 'You spent 1,234.50 €',
                sources: [makeSource(FinanceChatToolEnum.SPENDING_SUMMARY, '2025-10', ['Food'])]
            });
        })
    );

    it.effect('strips leaked tool-call markup in any separator or case, unclosed, control tokens and markdown from the answer', () =>
        expectAnswerDoneAfterValidCall(
            '- **You spent** __1,234.50 €__ [SPENDING_SUMMARY{filter:<ctrl46>Food<ctrl46>}] [SPENDING_SUMMARY_period:THIS_MONTH,_all:eating out] [spending_summary: food] [SPENDING_SUMMARY',
            'You spent 1,234.50 €'
        )
    );

    it.effect('keeps the minus of a negative amount at a line start while stripping bullets', () =>
        Effect.gen(function* () {
            const answer = '* Salary 2000 €\n- 120 € refund\n- $35 fee\n- USD 35 fee\n- ATM fee 2 €\n-35 € fee';
            const events = yield* runAsk(makeScriptedModel(makeToolCallingRespond([VALID_CALL], answer, [])), [
                makeSpendingTool(() => Effect.succeed(makeResult({
                    summary: [
                        { key: 'salary', value: '€2,000' },
                        { key: 'refund', value: '-€120' },
                        { key: 'fee', value: '-$35' },
                        { key: 'atm', value: '€2' },
                        { key: 'other', value: '-€35' }
                    ]
                })))
            ]);

            expect(events.at(-1)).toMatchObject({ text: 'Salary 2000 €\n- 120 € refund\n- $35 fee\n- USD 35 fee\nATM fee 2 €\n-35 € fee' });
        })
    );

    it.effect('lists no source for a tool call that found nothing to read', () =>
        Effect.gen(function* () {
            const unresolved = makeResult({ summary: [], rows: [], resolvedPeriod: null, resolvedNames: [] });
            const scripted = makeScriptedModel(makeToolCallingRespond([VALID_CALL], 'No category matches that name.', []));

            const events = yield* runAsk(scripted, [makeSpendingTool(() => Effect.succeed(unresolved))]);

            expect(events.at(-1)).toEqual({
                type: FinanceChatEventEnum.ANSWER_DONE,
                text: 'No category matches that name.',
                sources: []
            });
        })
    );

    it.effect('falls back when the answer is only a source footer', () => expectFallbackAfterValidCall(' [SPENDING_SUMMARY]'));

    it.effect('returns the tool output text to the model', () =>
        Effect.gen(function* () {
            const outputs: string[] = [];
            const scripted = makeScriptedModel(makeToolCallingRespond([VALID_CALL], 'done', outputs));

            yield* runAsk(scripted, [makeSpendingTool(() => Effect.succeed(makeResult()))]);

            expect(outputs).toEqual(['period: 2025-10\ntotal: 1,234.50 €']);
        })
    );

    it.effect('fails the stream with DbError when a tool fails', () =>
        Effect.gen(function* () {
            const failure = DbError.make({ cause: 'boom' });
            const scripted = makeScriptedModel(makeToolCallingRespond([VALID_CALL], 'done', []));

            const error = yield* runAskFailure(scripted, [makeSpendingTool(() => failure)]);

            expect(error).toBe(failure);
        })
    );

    it.effect('runs tools against the Db provided to ask', () =>
        Effect.gen(function* () {
            const callerDb = yield* Db;
            const scripted = makeScriptedModel(makeToolCallingRespond([VALID_CALL], 'done', []));
            const tool = makeSpendingTool(() =>
                Effect.map(Db, toolDb => makeResult({ resolvedNames: [toolDb === callerDb ? 'same-db' : 'other-db'] }))
            );

            const events = yield* runAsk(scripted, [tool]);

            expect(events.at(-1)).toMatchObject({ type: FinanceChatEventEnum.ANSWER_DONE, sources: [{ resolvedNames: ['same-db'] }] });
        })
    );

    it.effect('suppresses streaming snapshots that look like pending tool calls or JSON payloads', () =>
        Effect.gen(function* () {
            const scripted = makeScriptedModel(() =>
                Stream.fromIterable([
                    textSnapshot('<think>checking'),
                    textSnapshot('<tool_call>{"name": "MONEY_CHECK"}'),
                    textSnapshot('{"name": "MONEY_CHECK"}'),
                    textSnapshot('```json\n{"name": "SPENDING_SUMMARY"}'),
                    textSnapshot('You can ask about spending.'),
                    answerDone('<think>hidden</think><tool_call>{"name":"MONEY_CHECK"}</tool_call>You can ask about spending.')
                ])
            );

            const events = yield* runAsk(scripted, [RECURRING_TOOL]);

            expect(events).toEqual([
                { type: FinanceChatEventEnum.TEXT_SNAPSHOT, text: '' },
                { type: FinanceChatEventEnum.TEXT_SNAPSHOT, text: '' },
                { type: FinanceChatEventEnum.TEXT_SNAPSHOT, text: '' },
                { type: FinanceChatEventEnum.TEXT_SNAPSHOT, text: '' },
                { type: FinanceChatEventEnum.TEXT_SNAPSHOT, text: 'You can ask about spending.' },
                { type: FinanceChatEventEnum.ANSWER_DONE, text: 'You can ask about spending.', sources: [] }
            ]);
        })
    );

    it.effect('falls back instead of leaking a raw JSON tool-call payload in ANSWER_DONE', () =>
        expectFallbackAfterValidCall('{"name": "MONEY_CHECK"}')
    );

    it.effect('falls back on JSON array and property-order tool-call payloads in ANSWER_DONE', () =>
        Effect.gen(function* () {
            yield* expectFallbackAfterValidCall('[{"name":"MONEY_CHECK","arguments":{}}]');
            yield* expectFallbackAfterValidCall('Let me check {"arguments":{},"name":"ACCOUNT_BALANCES"}');
        })
    );

    it.effect('hides a tool name while it is being written, with or without markup', () =>
        Effect.gen(function* () {
            const snapshots = [
                'RECURRING',
                'recurring ch',
                '<RECURRING_CH',
                '**RECURRING_CHARGES**',
                '- RECURRING_CHARGES',
                'RECURRING_CHARGES({"per',
                'Let me check: RECURRING_CHARGES {"per',
                'Let me check: RECURRING_CH',
                'Let me check: recurring_ch',
                'RECURRING CHARGES {"p',
                'Let me check: recurring-charges({"p',
                '<function=RECURRING'
            ];
            const scripted = makeScriptedModel(() => Stream.fromIterable([...snapshots.map(textSnapshot), answerDone('You have none.')]));

            expect(yield* runAsk(scripted, [RECURRING_TOOL])).toEqual([
                ...snapshots.map(() => ({ type: FinanceChatEventEnum.TEXT_SNAPSHOT, text: '' })),
                { type: FinanceChatEventEnum.ANSWER_DONE, text: 'You have none.', sources: [] }
            ]);
        })
    );

    it.effect.each([
        'SPENDING_SUMMARY',
        'SPENDING_SUMMARY()',
        'SPENDING_SUMMARY({"period":"THIS_MONTH"',
        'SPENDING_SUMMARY(period="THIS_MONTH")',
        'Let me check: SPENDING_SUMMARY {"period":"THIS_MONTH"}',
        '<function=SPENDING_SUMMARY>\n<parameter=period>\nTHIS_MONTH\n</parameter>\n</function>\n</tool_call>',
        '[SPENDING_SUMMARY] {"period":"THIS_MONTH"}',
        '[SPENDING_SUMMARY]()',
        'Spending Summary()',
        'spending-summary({"period":"THIS_MONTH"})',
        'Spending Summary(period=THIS_MONTH)',
        'Let me check: spending-summary({})',
        'Spending summary: {"period":"THIS_MONTH"}'
    ])('falls back instead of showing the written tool call %s', answer => expectFallbackAfterValidCall(answer));

    it.effect('keeps an answer that only starts like a tool name or ends in a currency code', () =>
        Effect.gen(function* () {
            yield* expectAnswerDoneAfterValidCall('Spending summary (May): €1,234.50.', 'Spending summary (May): €1,234.50.');
            yield* expectAnswerDoneAfterValidCall('You spent 1,234.50 EUR', 'You spent 1,234.50 EUR');
        })
    );

    it.effect('shows streamed text that ends in capitals or names a tool in plain words', () =>
        Effect.gen(function* () {
            const snapshots = ['You hold some REC', 'Your recurring charges (monthly): none', 'Recurring charges: none'];
            const scripted = makeScriptedModel(() => Stream.fromIterable([...snapshots.map(textSnapshot), answerDone('You have none.')]));

            expect((yield* runAsk(scripted, [RECURRING_TOOL])).slice(0, -1)).toEqual(snapshots.map(textSnapshot));
        })
    );

    it.effect('preserves bracketed prose like account names in ANSWER_DONE', () =>
        expectAnswerDoneAfterValidCall('[Main] has €1,234.50.', '[Main] has €1,234.50.')
    );
});
