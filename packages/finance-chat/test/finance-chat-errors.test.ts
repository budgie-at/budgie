import { AiModelUnavailableReasonEnum, DbError } from '@budgie/contracts';
import { expect, layer } from '@effect/vitest';
import * as Deferred from 'effect/Deferred';
import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';
import * as Stream from 'effect/Stream';

import { FinanceChatEventEnum } from '../src/engine/enum/finance-chat-event.enum';
import { ChatContextExceededError } from '../src/engine/error/chat-context-exceeded.error';
import { ChatGuardrailError } from '../src/engine/error/chat-guardrail.error';
import { ChatModelUnavailableError } from '../src/engine/error/chat-model-unavailable.error';
import { UnsupportedLanguageError } from '../src/engine/error/unsupported-language.error';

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
import { makeSpendingTool, SPENDING_TOOL } from './harness/finance-tool-fixture';
import { TestDbLayer } from './test-context';

import type { FinanceChatModelError } from '../src/engine/interface/finance-chat-model-error.type';
import type { FinanceChatModelEvent } from '../src/engine/interface/finance-chat-model-event.type';
import type { Db } from '@budgie/contracts';

const passedThroughErrors = [
    ChatModelUnavailableError.make({ reason: AiModelUnavailableReasonEnum.APPLE_INTELLIGENCE_DISABLED }),
    UnsupportedLanguageError.make(),
    ChatGuardrailError.make(),
    ChatContextExceededError.make(),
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

            expect(error).toMatchObject({ _tag: 'ChatTimeoutError' });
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

            expect(error).toMatchObject({ _tag: 'ChatTimeoutError' });
        })
    );

    it.effect('retries once with the oldest half of the history after the context is exceeded', () =>
        Effect.gen(function* () {
            const scripted = makeScriptedModel((_request, _executeTool, attempt) =>
                attempt === 1
                    ? Stream.make(textSnapshot('Draft from the first attempt')).pipe(
                          Stream.concat(Stream.fail(ChatContextExceededError.make()))
                      )
                    : Stream.make(answerDone('ok'))
            );

            const events = yield* runAsk(scripted, [], { ...ASK_INPUT, history: [1, 2, 3, 4].map(index => makeTurn(index)) });

            expect(events).toEqual([{ type: FinanceChatEventEnum.ANSWER_FALLBACK }]);
            expect(scripted.requests.map(request => request.question.match(/q\d/gu))).toEqual([
                ['q1', 'q2', 'q3', 'q4'],
                ['q3', 'q4']
            ]);
        })
    );

    it.effect('does not retry the context failure more than once', () =>
        Effect.gen(function* () {
            const failure = ChatContextExceededError.make();
            const scripted = makeScriptedModel(() => Stream.fail(failure));

            const error = yield* runAskFailure(scripted, [], { ...ASK_INPUT, history: [1, 2].map(index => makeTurn(index)) });

            expect(error).toBe(failure);
            expect(scripted.requests).toHaveLength(2);
        })
    );

    it.effect('does not retry the context failure when there is no history to drop', () =>
        Effect.gen(function* () {
            const scripted = makeScriptedModel(() => Stream.fail(ChatContextExceededError.make()));

            yield* runAskFailure(scripted);

            expect(scripted.requests).toHaveLength(1);
        })
    );

    it.effect('gives a context retry a fresh argument retry budget', () =>
        Effect.gen(function* () {
            const invalid = { ...VALID_CALL, argumentsJson: '{' };
            const outputs: string[] = [];
            const scripted = makeScriptedModel((_request, executeTool, attempt) =>
                attempt === 1
                    ? runToolCalls([invalid, invalid], executeTool, outputs).pipe(
                          Stream.concat(Stream.fail(ChatContextExceededError.make()))
                      )
                    : runToolCalls([invalid, VALID_CALL], executeTool, outputs)
            );

            const events = yield* runAsk(scripted, [SPENDING_TOOL], { ...ASK_INPUT, history: [makeTurn(1)] });

            expect(outputs).toHaveLength(3);
            const answer = events.at(-1);

            expect(answer?.type === FinanceChatEventEnum.ANSWER_DONE ? answer.text : null).toContain('234.50');
        })
    );

    it.effect.each([
        { name: 'empty', tail: Stream.make(answerDone('')) },
        { name: 'blocked', tail: Stream.never },
        { name: 'failed', tail: Stream.fail(ChatGuardrailError.make()) }
    ])('ends the turn before the adapter tail can run: %s', ({ tail }) =>
        Effect.gen(function* () {
            const scripted = makeScriptedModel((_request, executeTool) =>
                Stream.fromEffectDrain(executeTool(VALID_CALL.name, VALID_CALL.argumentsJson)).pipe(Stream.concat(tail))
            );

            const events = yield* runAsk(scripted, [SPENDING_TOOL]);

            const answer = events.at(-1);

            expect(answer?.type === FinanceChatEventEnum.ANSWER_DONE ? answer.text : null).toContain('234.50');
        })
    );

    it.effect('releases the native-style callback scope after a successful tool call without resuming generation', () =>
        Effect.gen(function* () {
            const actions: string[] = [];
            const scripted = makeScriptedModel((_request, executeTool) =>
                Stream.callback<FinanceChatModelEvent, FinanceChatModelError, Db>(() =>
                    Effect.gen(function* () {
                        yield* Effect.addFinalizer(() => Effect.sync(() => actions.push('released')));
                        yield* executeTool(VALID_CALL.name, VALID_CALL.argumentsJson);
                        actions.push('generated');
                    })
                )
            );

            const events = yield* runAsk(scripted, [SPENDING_TOOL]);

            expect(events.at(-1)).toMatchObject({ type: FinanceChatEventEnum.ANSWER_DONE });
            expect(actions).toEqual(['released']);
        })
    );

    it.effect('cancels a pending lookup when the caller stops collecting', () =>
        Effect.gen(function* () {
            const started = yield* Deferred.make<void>();
            const released = yield* Deferred.make<void>();
            const tool = makeSpendingTool(() =>
                Deferred.succeed(started, undefined).pipe(
                    Effect.andThen(Effect.never),
                    Effect.ensuring(Deferred.succeed(released, undefined))
                )
            );
            const scripted = makeScriptedModel((_request, executeTool) =>
                Stream.fromEffectDrain(executeTool(VALID_CALL.name, VALID_CALL.argumentsJson))
            );
            const fiber = yield* Effect.forkChild(runAsk(scripted, [tool]));

            yield* Deferred.await(started);
            yield* Fiber.interrupt(fiber);

            expect(yield* Deferred.isDone(released)).toBe(true);
        })
    );
});
