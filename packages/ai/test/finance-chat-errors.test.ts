import { DbError } from '@budgie/contracts';
import { expect, layer } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';
import * as Stream from 'effect/Stream';

import { ChatGuardrailReasonEnum } from '../src/finance-chat/enum/chat-guardrail-reason.enum';
import { ChatModelUnavailableReasonEnum } from '../src/finance-chat/enum/chat-model-unavailable-reason.enum';
import { FinanceChatEventEnum } from '../src/finance-chat/enum/finance-chat-event.enum';
import { ChatContextExceededError } from '../src/finance-chat/error/chat-context-exceeded.error';
import { ChatGuardrailError } from '../src/finance-chat/error/chat-guardrail.error';
import { ChatModelUnavailableError } from '../src/finance-chat/error/chat-model-unavailable.error';
import { UnsupportedLanguageError } from '../src/finance-chat/error/unsupported-language.error';

import {
    advance,
    answerDone,
    ASK_INPUT,
    makeScriptedModel,
    makeTurn,
    runAsk,
    runAskFailure,
    runToolCalls,
    textSnapshot,
    VALID_CALL
} from './harness/finance-chat-harness';
import { makeResult, makeSpendingTool } from './harness/finance-tool-fixture';
import { TestDbLayer } from './test-context';

const passedThroughErrors = [
    ChatModelUnavailableError.make({ reason: ChatModelUnavailableReasonEnum.APPLE_INTELLIGENCE_DISABLED }),
    UnsupportedLanguageError.make({ language: 'uk' }),
    ChatGuardrailError.make({ reason: ChatGuardrailReasonEnum.REFUSAL }),
    ChatContextExceededError.make({ contextTokens: 4096 }),
    DbError.make({ cause: 'boom' })
];

layer(TestDbLayer)('FinanceChatService errors', it => {
    for (const failure of passedThroughErrors) {
        it.effect(`passes ${failure._tag} from the model through as the same typed error`, () =>
            Effect.gen(function* () {
                const scripted = makeScriptedModel(() => Stream.fail(failure));

                const error = yield* runAskFailure(scripted);

                expect(error).toBe(failure);
            })
        );
    }

    it.effect('fails with a ROUND timeout when the model is silent for 30 seconds', () =>
        Effect.gen(function* () {
            const scripted = makeScriptedModel(() => Stream.make(textSnapshot('thinking')).pipe(Stream.concat(Stream.never)));
            const fiber = yield* Effect.forkChild(runAskFailure(scripted));

            yield* advance(31);
            const error = yield* Fiber.join(fiber);

            expect(error).toMatchObject({ _tag: 'ChatTimeoutError', scope: 'ROUND' });
        })
    );

    it.effect('fails with a QUESTION timeout when the turn runs past 90 seconds although the model keeps emitting', () =>
        Effect.gen(function* () {
            const scripted = makeScriptedModel(() =>
                Stream.fromIterable([1, 2, 3, 4, 5]).pipe(
                    Stream.mapEffect(() => Effect.sleep('20 seconds').pipe(Effect.as(textSnapshot('thinking'))))
                )
            );
            const fiber = yield* Effect.forkChild(runAskFailure(scripted));

            yield* advance(100);
            const error = yield* Fiber.join(fiber);

            expect(error).toMatchObject({ _tag: 'ChatTimeoutError', scope: 'QUESTION' });
        })
    );

    it.effect('retries once with the oldest half of the history after the context is exceeded', () =>
        Effect.gen(function* () {
            const scripted = makeScriptedModel((_request, _executeTool, attempt) =>
                attempt === 1 ? Stream.fail(ChatContextExceededError.make({ contextTokens: 4096 })) : Stream.make(answerDone('ok'))
            );

            const events = yield* runAsk(scripted, [], { ...ASK_INPUT, history: [1, 2, 3, 4].map(index => makeTurn(index)) });

            expect(events.at(-1)).toMatchObject({ text: 'ok' });
            expect(scripted.requests.map(request => request.history.map(message => message.content))).toEqual([
                ['q1', 'a1', 'q2', 'a2', 'q3', 'a3', 'q4', 'a4'],
                ['q3', 'a3', 'q4', 'a4']
            ]);
        })
    );

    it.effect('does not retry the context failure more than once', () =>
        Effect.gen(function* () {
            const failure = ChatContextExceededError.make({ contextTokens: 4096 });
            const scripted = makeScriptedModel(() => Stream.fail(failure));

            const error = yield* runAskFailure(scripted, [], { ...ASK_INPUT, history: [1, 2].map(index => makeTurn(index)) });

            expect(error).toBe(failure);
            expect(scripted.requests).toHaveLength(2);
        })
    );

    it.effect('does not retry the context failure when there is no history to drop', () =>
        Effect.gen(function* () {
            const scripted = makeScriptedModel(() => Stream.fail(ChatContextExceededError.make({ contextTokens: 4096 })));

            yield* runAskFailure(scripted);

            expect(scripted.requests).toHaveLength(1);
        })
    );

    it.effect('carries the tool call budget across the context retry so a question never runs more than three tools', () =>
        Effect.gen(function* () {
            const outputs: string[] = [];
            const runCount = { value: 0 };
            const tool = makeSpendingTool(() =>
                Effect.sync(() => {
                    runCount.value += 1;

                    return makeResult();
                })
            );
            const scripted = makeScriptedModel((_request, executeTool, attempt) =>
                attempt === 1
                    ? runToolCalls([VALID_CALL, VALID_CALL, VALID_CALL], executeTool, outputs).pipe(
                          Stream.concat(Stream.fail(ChatContextExceededError.make({ contextTokens: 4096 })))
                      )
                    : runToolCalls([VALID_CALL], executeTool, outputs).pipe(Stream.concat(Stream.make(answerDone('ok'))))
            );

            const events = yield* runAsk(scripted, [tool], { ...ASK_INPUT, history: [1, 2].map(index => makeTurn(index)) });

            expect(runCount.value).toBe(3);
            expect(outputs[3]).toBe('Tool budget exhausted. Answer with what you have.');
            expect(events.at(-1)).toEqual({ type: FinanceChatEventEnum.ANSWER_DONE, text: 'ok', sources: [] });
        })
    );
});
