import { expect, layer } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { FinanceChatEventEnum } from '../src/finance-chat/enum/finance-chat-event.enum';
import { FinanceChatFallbackReasonEnum } from '../src/finance-chat/enum/finance-chat-fallback-reason.enum';
import { FinanceChatToolEnum } from '../src/finance-chat/enum/finance-chat-tool.enum';

import { makeScriptedModel, makeSource, makeToolCallingRespond, runAsk, VALID_CALL } from './harness/finance-chat-harness';
import { INVALID_SPENDING_ARGUMENTS, makeResult, makeSpendingTool, RECURRING_TOOL } from './harness/finance-tool-fixture';
import { TestDbLayer } from './test-context';

import type { ToolCallInterface } from './harness/finance-chat-harness';

const INVALID_CALL = { name: 'SPENDING_SUMMARY', argumentsJson: INVALID_SPENDING_ARGUMENTS };

const INVALID_ARGUMENTS_TEXT = 'Invalid arguments for SPENDING_SUMMARY. Call it again with arguments that match its schema.';

const FALLBACK_EVENT = { type: FinanceChatEventEnum.ANSWER_FALLBACK, reason: FinanceChatFallbackReasonEnum.INVALID_TOOL_ARGUMENTS };

const runCalls = (calls: readonly ToolCallInterface[], runCount = { value: 0 }) => {
    const outputs: string[] = [];
    const tool = makeSpendingTool(() =>
        Effect.sync(() => {
            runCount.value += 1;

            return makeResult();
        })
    );
    const scripted = makeScriptedModel(makeToolCallingRespond(calls, 'done', outputs));

    return runAsk(scripted, [tool, RECURRING_TOOL]).pipe(Effect.map(events => ({ events, outputs, runCount })));
};

layer(TestDbLayer)('FinanceChatService tool executor', it => {
    it.effect('answers three calls and reports the budget as exhausted from the fourth', () =>
        Effect.gen(function* () {
            const { outputs, runCount } = yield* runCalls([VALID_CALL, VALID_CALL, VALID_CALL, VALID_CALL]);

            expect(runCount.value).toBe(3);
            expect(outputs).toHaveLength(4);
            expect(outputs.slice(0, 3).every(output => output.includes('total: 1,234.50 €'))).toBe(true);
            expect(outputs[3]).toBe('Tool budget exhausted. Answer with what you have.');
        })
    );

    it.effect('returns an error text on the first rejected call and lets the model retry', () =>
        Effect.gen(function* () {
            const { events, outputs } = yield* runCalls([INVALID_CALL, VALID_CALL]);

            expect(outputs[0]).toBe(INVALID_ARGUMENTS_TEXT);
            expect(outputs[1]).toContain('total: 1,234.50 €');
            expect(events.at(-1)).toMatchObject({ type: FinanceChatEventEnum.ANSWER_DONE, text: 'done' });
        })
    );

    it.effect('ends the turn with the localizable fallback event on the second rejected call', () =>
        Effect.gen(function* () {
            const { events, outputs, runCount } = yield* runCalls([INVALID_CALL, INVALID_CALL, VALID_CALL]);

            expect(outputs).toEqual([INVALID_ARGUMENTS_TEXT]);
            expect(runCount.value).toBe(0);
            expect(events.at(-1)).toEqual(FALLBACK_EVENT);
        })
    );

    it.effect('attaches no sources to the fallback event even when a tool ran before it', () =>
        Effect.gen(function* () {
            const { events } = yield* runCalls([VALID_CALL, INVALID_CALL, INVALID_CALL]);

            expect(events.at(-1)).toEqual(FALLBACK_EVENT);
            expect(events.some(event => event.type === FinanceChatEventEnum.ANSWER_DONE)).toBe(false);
        })
    );

    it.effect('treats an unknown tool as a rejected call and shows the available tools', () =>
        Effect.gen(function* () {
            const { events, outputs } = yield* runCalls([{ name: 'DROP_TABLE', argumentsJson: '{}' }]);

            expect(outputs[0]).toBe('Unknown tool. Use one of: SPENDING_SUMMARY, RECURRING_CHARGES.');
            expect(events.map(event => event.type)).toEqual([FinanceChatEventEnum.TEXT_SNAPSHOT, FinanceChatEventEnum.ANSWER_DONE]);
        })
    );

    it.effect('treats malformed JSON as a rejected call', () =>
        Effect.gen(function* () {
            const { outputs } = yield* runCalls([{ name: 'SPENDING_SUMMARY', argumentsJson: '{not json' }]);

            expect(outputs[0]).toBe(INVALID_ARGUMENTS_TEXT);
        })
    );

    it.effect('treats an undeclared argument as a rejected call', () =>
        Effect.gen(function* () {
            const { outputs, runCount } = yield* runCalls([
                { name: 'SPENDING_SUMMARY', argumentsJson: '{"period":"LAST_MONTH","groupBy":"CATEGORY","currency":"USD"}' }
            ]);

            expect(outputs[0]).toBe(INVALID_ARGUMENTS_TEXT);
            expect(runCount.value).toBe(0);
        })
    );

    it.effect('reads blank arguments as an empty object', () =>
        Effect.gen(function* () {
            const { outputs } = yield* runCalls([{ name: 'RECURRING_CHARGES', argumentsJson: '  ' }]);

            expect(outputs[0]).toBe('monthly total: 45.00 €');
        })
    );

    it.effect('records sources only for calls that ran a tool', () =>
        Effect.gen(function* () {
            const { events } = yield* runCalls([INVALID_CALL, VALID_CALL, VALID_CALL, VALID_CALL, VALID_CALL]);

            expect(events.at(-1)).toMatchObject({
                type: FinanceChatEventEnum.ANSWER_DONE,
                sources: [
                    makeSource(FinanceChatToolEnum.SPENDING_SUMMARY, '2025-10', []),
                    makeSource(FinanceChatToolEnum.SPENDING_SUMMARY, '2025-10', [])
                ]
            });
        })
    );
});
