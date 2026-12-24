import { Db, DbError } from '@budgie/contracts';
import { expect, layer } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Stream from 'effect/Stream';

import { FinanceChatEventEnum } from '../src/engine/enum/finance-chat-event.enum';
import { FinanceChatToolEnum } from '../src/engine/enum/finance-chat-tool.enum';

import {
    answerDone,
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
                makeToolCallingRespond([VALID_CALL, { name: 'RECURRING_CHARGES', argumentsJson: '{}' }], 'You spent 300 €', outputs)
            );

            const events = yield* runAsk(scripted, tools);

            expect(events).toEqual([
                { type: FinanceChatEventEnum.TOOL_STARTED, tool: FinanceChatToolEnum.SPENDING_SUMMARY },
                { type: FinanceChatEventEnum.TOOL_STARTED, tool: FinanceChatToolEnum.RECURRING_CHARGES },
                { type: FinanceChatEventEnum.TEXT_SNAPSHOT, text: 'You spent 300 €' },
                {
                    type: FinanceChatEventEnum.ANSWER_DONE,
                    text: 'You spent 300 €',
                    sources: [
                        makeSource(FinanceChatToolEnum.SPENDING_SUMMARY, '2025-10', ['Food']),
                        makeSource(FinanceChatToolEnum.RECURRING_CHARGES, null, [])
                    ]
                }
            ]);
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
            const scripted = makeScriptedModel(makeToolCallingRespond([], 'You spent 300 € on food.', []));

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
                makeToolCallingRespond([VALID_CALL, VALID_CALL], 'You spent 300 € [SPENDING_SUMMARY period=2025-10]', [])
            );

            const events = yield* runAsk(scripted, [tool]);

            expect(events.at(-1)).toEqual({
                type: FinanceChatEventEnum.ANSWER_DONE,
                text: 'You spent 300 €',
                sources: [makeSource(FinanceChatToolEnum.SPENDING_SUMMARY, '2025-10', ['Food'])]
            });
        })
    );

    it.effect('strips leaked tool-call markup in any separator or case, unclosed, control tokens and markdown from the answer', () =>
        expectAnswerDoneAfterValidCall(
            '- **You spent** __207 €__ [SPENDING_SUMMARY{filter:<ctrl46>Food<ctrl46>}] [SPENDING_SUMMARY_period:THIS_MONTH,_all:eating out] [spending_summary: food] [SPENDING_SUMMARY',
            'You spent 207 €'
        )
    );

    it.effect('keeps the minus of a negative amount at a line start while stripping bullets', () =>
        Effect.gen(function* () {
            const answer = '* Salary 2000 €\n- 120 € refund\n- $35 fee\n- USD 35 fee\n- ATM fee 2 €\n-35 € fee';
            const events = yield* runAsk(makeScriptedModel(makeToolCallingRespond([VALID_CALL], answer, [])), [
                makeSpendingTool(() => Effect.succeed(makeResult()))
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
                    textSnapshot('<tool_call>{"name": "NET_WORTH_AND_RUNWAY"}'),
                    textSnapshot('{"name": "NET_WORTH_AND_RUNWAY"}'),
                    textSnapshot('```json\n{"name": "SPENDING_SUMMARY"}'),
                    textSnapshot('You can ask about spending.'),
                    answerDone('<think>hidden</think><tool_call>{"name":"NET_WORTH_AND_RUNWAY"}</tool_call>You can ask about spending.')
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
        expectFallbackAfterValidCall('{"name": "NET_WORTH_AND_RUNWAY"}')
    );

    it.effect('falls back on JSON array and property-order tool-call payloads in ANSWER_DONE', () =>
        Effect.gen(function* () {
            yield* expectFallbackAfterValidCall('[{"name":"NET_WORTH_AND_RUNWAY","arguments":{}}]');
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
            yield* expectAnswerDoneAfterValidCall('Spending summary (May): €170.00.', 'Spending summary (May): €170.00.');
            yield* expectAnswerDoneAfterValidCall('You spent 170.00 EUR', 'You spent 170.00 EUR');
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
        expectAnswerDoneAfterValidCall('[Main] has €170.00.', '[Main] has €170.00.')
    );
});
