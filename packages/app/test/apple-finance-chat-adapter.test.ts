import { vi } from 'bun:test';

import { AiModelUnavailableReasonEnum } from '@budgie/contracts';
import {
    APPLE_FOUNDATION_FINANCE_CHAT_PROFILE,
    FinanceChatEventEnum,
    FinanceChatToolEnum,
    FinanceToolArgumentsError
} from '@budgie/finance-chat';
import { describe, expect, it } from '@effect/vitest';
import * as Cause from 'effect/Cause';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Fiber from 'effect/Fiber';
import * as Layer from 'effect/Layer';
import * as Stream from 'effect/Stream';

import { AppleAvailabilityStatusEnum } from '../modules/apple-foundation-models/src/apple-availability-status.enum';
import { AppleErrorCodeEnum } from '../modules/apple-foundation-models/src/apple-error-code.enum';
import { AppleEventTypeEnum } from '../modules/apple-foundation-models/src/apple-event-type.enum';
import { AppleHistoryRoleEnum } from '../modules/apple-foundation-models/src/apple-history-role.enum';
import { AppleUnavailableReasonEnum } from '../modules/apple-foundation-models/src/apple-unavailable-reason.enum';
import { AppleFoundationModelsAvailabilityService } from '../src/ai/service/apple-foundation-models-availability.service';
import { AppleFinanceChatAdapter } from '../src/finance-chat/service/apple-finance-chat-adapter.service';

import { FakeAppleTokenCountOutcomeEnum, fakeApple } from './fixture/fake-apple-foundation-models-module';
import { buildFinanceChatRequest } from './fixture/finance-chat-request';
import { inertDbLayer } from './fixture/inert-db-layer';
import { runWithClock } from './fixture/run-with-clock';

import type { FinanceToolExecutor } from '@budgie/finance-chat';

const hoisted = vi.hoisted(() => ({
    appState: { currentState: 'active', addEventListener: () => ({ remove: () => undefined }) }
}));

vi.mock('react-native', () => ({ AppState: hoisted.appState }));
vi.mock('expo-constants', () => ({ default: { expoConfig: { extra: { aiEnabled: true } } } }));
vi.mock('../modules/apple-foundation-models', async () => ({
    AppleFoundationModelsModule: (await import('./fixture/fake-apple-foundation-models-module')).fakeApple.module
}));

const TOOL_PARAMETERS = {
    type: 'object',
    properties: { period: { type: 'string', enum: ['THIS_MONTH', 'LAST_MONTH'] } },
    required: ['period'],
    additionalProperties: false
} as const;

const REQUEST = buildFinanceChatRequest(APPLE_FOUNDATION_FINANCE_CHAT_PROFILE, TOOL_PARAMETERS);

const adapterLayer = Layer.effect(AppleFinanceChatAdapter, AppleFinanceChatAdapter.make).pipe(
    Layer.provide(AppleFoundationModelsAvailabilityService.layer)
);

const executeTool = (output: string) => () => Effect.succeed(output);

const collect = (executor: FinanceToolExecutor = executeTool('total: €170.00')) =>
    Effect.flatMap(AppleFinanceChatAdapter, adapter => Stream.runCollect(adapter.respond(REQUEST, executor))).pipe(
        Effect.provide(Layer.merge(adapterLayer, inertDbLayer))
    );

const settleUntil = (predicate: () => boolean) => Effect.yieldNow.pipe(Effect.repeat({ until: predicate }));

const PERMIT_ACQUIRED_EVENT = { type: FinanceChatEventEnum.TEXT_SNAPSHOT, text: '' };

const RATE_LIMITED_EVENT = { type: AppleEventTypeEnum.ERROR, code: AppleErrorCodeEnum.RATE_LIMITED, detail: 'rateLimited' } as const;

describe('AppleFinanceChatAdapter', () => {
    it.effect('serves the Apple profile constant', () =>
        Effect.gen(function* () {
            const adapter = yield* AppleFinanceChatAdapter.pipe(Effect.provide(adapterLayer));

            expect(yield* adapter.profile.pipe(Effect.provide(inertDbLayer))).toEqual(APPLE_FOUNDATION_FINANCE_CHAT_PROFILE);
        })
    );

    it.effect('counts tokens natively and estimates when the native count is missing or fails', () =>
        Effect.gen(function* () {
            const adapter = yield* AppleFinanceChatAdapter.pipe(Effect.provide(adapterLayer));

            fakeApple.configure({ tokenCount: 7 });
            expect(yield* adapter.countTokens('hello').pipe(Effect.provide(inertDbLayer))).toBe(7);

            fakeApple.configure({ tokenCountOutcome: FakeAppleTokenCountOutcomeEnum.MISSING });
            expect(yield* adapter.countTokens('123456789').pipe(Effect.provide(inertDbLayer))).toBe(3);

            fakeApple.configure({ tokenCountOutcome: FakeAppleTokenCountOutcomeEnum.REJECTED });
            expect(yield* adapter.countTokens('123456789').pipe(Effect.provide(inertDbLayer))).toBe(3);
        })
    );

    it.effect('turns deltas and replacements into cumulative snapshots and finishes with the final text', () =>
        Effect.gen(function* () {
            fakeApple.configure({
                script: api => {
                    api.emit({ type: AppleEventTypeEnum.DELTA, text: 'You' });
                    api.emit({ type: AppleEventTypeEnum.DELTA, text: ' spent' });
                    api.emit({ type: AppleEventTypeEnum.REPLACE, text: 'Total' });
                    api.emit({ type: AppleEventTypeEnum.DONE, text: 'Total: €170.00.' });

                    return Promise.resolve();
                }
            });

            expect(Array.from(yield* collect())).toEqual([
                PERMIT_ACQUIRED_EVENT,
                { type: FinanceChatEventEnum.TEXT_SNAPSHOT, text: 'You' },
                { type: FinanceChatEventEnum.TEXT_SNAPSHOT, text: 'You spent' },
                { type: FinanceChatEventEnum.TEXT_SNAPSHOT, text: 'Total' },
                { type: FinanceChatEventEnum.ANSWER_DONE, text: 'Total: €170.00.' }
            ]);
        })
    );

    it.effect('sends the request to the native module with history roles, schema text, caps and stream flag', () =>
        Effect.gen(function* () {
            fakeApple.configure();
            hoisted.appState.currentState = 'active';
            yield* collect();
            hoisted.appState.currentState = 'background';
            yield* collect();
            hoisted.appState.currentState = 'active';

            const [foreground, background] = fakeApple.calls.starts;

            expect(foreground).toMatchObject({
                instructions: 'You are a finance assistant.',
                prompt: 'How much did I spend this month?',
                history: [
                    { role: AppleHistoryRoleEnum.USER, content: 'first question' },
                    { role: AppleHistoryRoleEnum.ASSISTANT, content: 'first answer' }
                ],
                maxToolRounds: 3,
                maximumResponseTokens: APPLE_FOUNDATION_FINANCE_CHAT_PROFILE.answerReserveTokens,
                stream: true
            });
            expect(foreground.tools).toEqual([
                {
                    name: FinanceChatToolEnum.SPENDING_SUMMARY,
                    description: 'Total spending for a period.',
                    parametersJsonSchema:
                        '{"type":"object","properties":{"period":{"type":"string","enum":["THIS_MONTH","LAST_MONTH"]}},"required":["period"],"additionalProperties":false}'
                }
            ]);
            expect(background.stream).toBe(false);
            expect(fakeApple.calls.cancelledRequestIds).toHaveLength(2);
            expect(fakeApple.listenerCount()).toBe(0);
        })
    );

    it.effect('runs a tool call, resolves it with the executor output and clears the provisional text first', () =>
        Effect.gen(function* () {
            const executed: { name: string; argumentsJson: string }[] = [];

            fakeApple.configure({
                script: async api => {
                    api.emit({ type: AppleEventTypeEnum.DELTA, text: 'Let me check' });
                    api.emit({
                        type: AppleEventTypeEnum.TOOL_CALL,
                        callId: 'call-1',
                        name: FinanceChatToolEnum.SPENDING_SUMMARY,
                        argumentsJson: '{"period":"THIS_MONTH"}'
                    });
                    const { result } = await api.nextToolResult();

                    api.emit({ type: AppleEventTypeEnum.DELTA, text: `Saw ${result}` });
                    api.emit({ type: AppleEventTypeEnum.DONE, text: `Saw ${result}` });
                }
            });

            const events = yield* collect((name, argumentsJson) =>
                Effect.sync(() => {
                    executed.push({ name, argumentsJson });

                    return 'total: €170.00';
                })
            );

            expect(executed).toEqual([{ name: FinanceChatToolEnum.SPENDING_SUMMARY, argumentsJson: '{"period":"THIS_MONTH"}' }]);
            expect(fakeApple.calls.resolvedToolCalls).toEqual([{ callId: 'call-1', result: 'total: €170.00' }]);
            expect(fakeApple.listenerCount()).toBe(0);
            expect(Array.from(events)).toEqual([
                PERMIT_ACQUIRED_EVENT,
                { type: FinanceChatEventEnum.TEXT_SNAPSHOT, text: 'Let me check' },
                { type: FinanceChatEventEnum.TEXT_SNAPSHOT, text: '' },
                { type: FinanceChatEventEnum.TOOL_STARTED, tool: FinanceChatToolEnum.SPENDING_SUMMARY },
                { type: FinanceChatEventEnum.TEXT_SNAPSHOT, text: 'Saw total: €170.00' },
                { type: FinanceChatEventEnum.ANSWER_DONE, text: 'Saw total: €170.00' }
            ]);
        })
    );

    it.effect('handles tool calls the framework issues concurrently one at a time', () =>
        Effect.gen(function* () {
            const running = { current: 0, peak: 0 };

            fakeApple.configure({
                script: async api => {
                    api.emit({
                        type: AppleEventTypeEnum.TOOL_CALL,
                        callId: 'call-1',
                        name: FinanceChatToolEnum.SPENDING_SUMMARY,
                        argumentsJson: '{}'
                    });
                    api.emit({
                        type: AppleEventTypeEnum.TOOL_CALL,
                        callId: 'call-2',
                        name: FinanceChatToolEnum.BUDGET_STATUS,
                        argumentsJson: '{}'
                    });
                    await Promise.all([api.nextToolResult(), api.nextToolResult()]);
                    api.emit({ type: AppleEventTypeEnum.DONE, text: 'both' });
                }
            });

            yield* collect(name =>
                Effect.sync(() => {
                    running.current += 1;
                    running.peak = Math.max(running.peak, running.current);
                }).pipe(
                    Effect.andThen(Effect.yieldNow),
                    Effect.andThen(
                        Effect.sync(() => {
                            running.current -= 1;

                            return name;
                        })
                    )
                )
            );

            expect(running.peak).toBe(1);
            expect(fakeApple.calls.resolvedToolCalls).toEqual([
                { callId: 'call-1', result: FinanceChatToolEnum.SPENDING_SUMMARY },
                { callId: 'call-2', result: FinanceChatToolEnum.BUDGET_STATUS }
            ]);
        })
    );

    it.effect('ignores events that belong to another request', () =>
        Effect.gen(function* () {
            fakeApple.configure({
                script: api => {
                    api.emitForOtherRequest({ type: AppleEventTypeEnum.DELTA, text: 'foreign' });
                    api.emit({ type: AppleEventTypeEnum.DONE, text: 'mine' });

                    return Promise.resolve();
                }
            });

            expect(Array.from(yield* collect())).toEqual([PERMIT_ACQUIRED_EVENT, { type: FinanceChatEventEnum.ANSWER_DONE, text: 'mine' }]);
        })
    );

    it.effect('fails with unusable output when the final answer is empty', () =>
        Effect.gen(function* () {
            fakeApple.configure({
                script: api => {
                    api.emit({ type: AppleEventTypeEnum.DONE, text: '   ' });

                    return Promise.resolve();
                }
            });

            expect(yield* Effect.flip(collect())).toMatchObject({ _tag: 'FinanceToolArgumentsError' });
        })
    );

    it.effect.each([
        [AppleErrorCodeEnum.CONTEXT_EXCEEDED, { _tag: 'ChatContextExceededError' }],
        [AppleErrorCodeEnum.UNSUPPORTED_LOCALE, { _tag: 'UnsupportedLanguageError' }],
        [AppleErrorCodeEnum.GUARDRAIL, { _tag: 'ChatGuardrailError' }],
        [AppleErrorCodeEnum.REFUSAL, { _tag: 'ChatGuardrailError' }],
        [AppleErrorCodeEnum.CANCELLED, { _tag: 'ChatModelUnavailableError', reason: AiModelUnavailableReasonEnum.MODEL_NOT_READY }],
        [AppleErrorCodeEnum.MODEL_UNAVAILABLE, { _tag: 'ChatModelUnavailableError', reason: AiModelUnavailableReasonEnum.MODEL_NOT_READY }],
        [AppleErrorCodeEnum.UNSUPPORTED_SCHEMA, { _tag: 'ChatModelUnavailableError', reason: AiModelUnavailableReasonEnum.PLATFORM }]
    ] as const)('maps the native error code %s to its typed port error', ([code, expected]) =>
        Effect.gen(function* () {
            fakeApple.configure({
                script: api => {
                    api.emit({ type: AppleEventTypeEnum.ERROR, code, detail: 'detail' });

                    return Promise.resolve();
                }
            });

            expect(yield* Effect.flip(collect())).toMatchObject(expected);
            expect(fakeApple.listenerCount()).toBe(0);
        })
    );

    it.effect('turns an unknown native error into a defect that carries only the case name', () =>
        Effect.gen(function* () {
            fakeApple.configure({
                script: api => {
                    api.emit({ type: AppleEventTypeEnum.ERROR, code: AppleErrorCodeEnum.UNKNOWN, detail: 'decodingFailure' });

                    return Promise.resolve();
                }
            });

            const exit = yield* Effect.exit(collect());

            expect(Exit.isFailure(exit) && Cause.squash(exit.cause)).toBe('decodingFailure');
        })
    );

    it.effect.each([
        [AppleUnavailableReasonEnum.OS_TOO_OLD, AiModelUnavailableReasonEnum.OS_TOO_OLD],
        [AppleUnavailableReasonEnum.DEVICE_NOT_ELIGIBLE, AiModelUnavailableReasonEnum.DEVICE_NOT_ELIGIBLE],
        [AppleUnavailableReasonEnum.APPLE_INTELLIGENCE_DISABLED, AiModelUnavailableReasonEnum.APPLE_INTELLIGENCE_DISABLED],
        [AppleUnavailableReasonEnum.MODEL_NOT_READY, AiModelUnavailableReasonEnum.MODEL_NOT_READY],
        [AppleUnavailableReasonEnum.PLATFORM, AiModelUnavailableReasonEnum.PLATFORM],
        [AppleUnavailableReasonEnum.UNKNOWN, AiModelUnavailableReasonEnum.MODEL_NOT_READY]
    ] as const)('refuses to start when the model reports %s', ([reason, expectedReason]) =>
        Effect.gen(function* () {
            fakeApple.configure({ availability: { status: AppleAvailabilityStatusEnum.UNAVAILABLE, reason } });

            expect(yield* Effect.flip(collect())).toMatchObject({ _tag: 'ChatModelUnavailableError', reason: expectedReason });
            expect(fakeApple.calls.starts).toEqual([]);
        })
    );

    it.effect('propagates an executor failure and cancels the native request', () =>
        Effect.gen(function* () {
            fakeApple.configure({
                script: async api => {
                    api.emit({
                        type: AppleEventTypeEnum.TOOL_CALL,
                        callId: 'call-1',
                        name: FinanceChatToolEnum.SPENDING_SUMMARY,
                        argumentsJson: '{}'
                    });
                    await api.waitForCancel();
                }
            });

            const error = yield* Effect.flip(collect(() => FinanceToolArgumentsError.make()));

            expect(error).toMatchObject({ _tag: 'FinanceToolArgumentsError' });
            expect(fakeApple.calls.cancelledRequestIds).toHaveLength(1);
            expect(fakeApple.listenerCount()).toBe(0);
        })
    );

    it.effect('retries a rate limit that start emits before it resolves and succeeds after a pause', () =>
        Effect.gen(function* () {
            fakeApple.configure({
                emitOnStart: () => (fakeApple.calls.starts.length === 1 ? RATE_LIMITED_EVENT : null),
                script: api => {
                    if (fakeApple.calls.starts.length > 1) {
                        api.emit({ type: AppleEventTypeEnum.DONE, text: 'second try' });
                    }

                    return Promise.resolve();
                }
            });

            const exit = yield* runWithClock(collect());

            expect(exit).toEqual(
                Exit.succeed([PERMIT_ACQUIRED_EVENT, PERMIT_ACQUIRED_EVENT, { type: FinanceChatEventEnum.ANSWER_DONE, text: 'second try' }])
            );
            expect(fakeApple.calls.starts).toHaveLength(2);
        })
    );

    const expectModelNotReady = Effect.fnUntraced(function* (startCount: number) {
        const exit = yield* runWithClock(collect().pipe(Effect.flip));

        expect(Exit.isSuccess(exit) && exit.value).toMatchObject({
            _tag: 'ChatModelUnavailableError',
            reason: AiModelUnavailableReasonEnum.MODEL_NOT_READY
        });
        expect(fakeApple.calls.starts).toHaveLength(startCount);
    });

    it.effect('reports the model as not ready when rate limiting never clears', () =>
        Effect.gen(function* () {
            fakeApple.configure({
                script: api => {
                    api.emit(RATE_LIMITED_EVENT);

                    return Promise.resolve();
                }
            });

            yield* expectModelNotReady(3);
        })
    );

    it.effect('does not retry a rate limit that hit after a tool call already ran', () =>
        Effect.gen(function* () {
            fakeApple.configure({
                script: async api => {
                    api.emit({
                        type: AppleEventTypeEnum.TOOL_CALL,
                        callId: 'call-1',
                        name: FinanceChatToolEnum.SPENDING_SUMMARY,
                        argumentsJson: '{"period":"THIS_MONTH"}'
                    });
                    await api.nextToolResult();
                    api.emit(RATE_LIMITED_EVENT);
                }
            });

            yield* expectModelNotReady(1);
        })
    );

    it.effect('cancels the native request on interruption and starts the next request only after the cancel finished', () =>
        Effect.gen(function* () {
            fakeApple.configure({
                isCancelHeld: true,
                script: async api => {
                    if (fakeApple.calls.starts.length === 1) {
                        await api.waitForCancel();

                        return;
                    }

                    api.emit({ type: AppleEventTypeEnum.DONE, text: 'second' });
                }
            });
            const adapter = yield* AppleFinanceChatAdapter.pipe(Effect.provide(adapterLayer));
            const respond = Stream.runCollect(adapter.respond(REQUEST, executeTool(''))).pipe(Effect.provide(inertDbLayer));
            const first = yield* respond.pipe(Effect.forkChild);

            yield* settleUntil(() => fakeApple.calls.starts.length === 1);
            const second = yield* respond.pipe(Effect.forkChild);

            yield* Fiber.interrupt(first).pipe(Effect.forkChild);
            yield* settleUntil(() => fakeApple.calls.cancelledRequestIds.length === 1);
            yield* Effect.yieldNow.pipe(Effect.repeat({ times: 20 }));
            expect(fakeApple.calls.starts).toHaveLength(1);

            fakeApple.releaseCancels();
            const exit = yield* Fiber.await(second);

            expect(fakeApple.calls.starts).toHaveLength(2);
            expect(fakeApple.calls.cancelledRequestIds).toHaveLength(2);
            expect(exit).toEqual(Exit.succeed([PERMIT_ACQUIRED_EVENT, { type: FinanceChatEventEnum.ANSWER_DONE, text: 'second' }]));
            expect(fakeApple.listenerCount()).toBe(0);
        })
    );

    it.effect('emits its first event only after it takes the shared Apple permit', () =>
        Effect.gen(function* () {
            fakeApple.configure({
                script: api => {
                    api.emit({ type: AppleEventTypeEnum.DONE, text: 'after the wait' });

                    return Promise.resolve();
                }
            });
            const { adapter, availability } = yield* Effect.all({
                adapter: AppleFinanceChatAdapter,
                availability: AppleFoundationModelsAvailabilityService
            }).pipe(Effect.provide(Layer.provideMerge(adapterLayer, AppleFoundationModelsAvailabilityService.layer)));
            const events: unknown[] = [];

            yield* availability.requestPermit.take(1);
            const fiber = yield* adapter.respond(REQUEST, executeTool('')).pipe(
                Stream.runForEach(event => Effect.sync(() => void events.push(event))),
                Effect.provide(inertDbLayer),
                Effect.forkChild
            );

            yield* Effect.yieldNow.pipe(Effect.repeat({ times: 20 }));
            expect(events).toEqual([]);

            yield* availability.requestPermit.release(1);
            yield* Fiber.join(fiber);

            expect(events).toEqual([PERMIT_ACQUIRED_EVENT, { type: FinanceChatEventEnum.ANSWER_DONE, text: 'after the wait' }]);
        })
    );
});
