import { vi } from 'bun:test';

import { AiModelUnavailableReasonEnum } from '@budgie/contracts';
import { FinanceChatEventEnum, FinanceChatToolEnum, BUDGIE_LITE_FINANCE_CHAT_PROFILE } from '@budgie/finance-chat';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';
import * as Layer from 'effect/Layer';
import * as Semaphore from 'effect/Semaphore';
import * as Stream from 'effect/Stream';

import { AiSubsystemNameEnum } from '../src/ai/enum/ai-subsystem-name.enum';
import { AiNotReadyError } from '../src/ai/error/ai-not-ready.error';
import { AiModelDownloadService } from '../src/ai/service/ai-model-download.service';
import { CHAT_CONTEXT_SIZE, STOP_TOKENS } from '../src/ai/utils/ai-constants.util';
import { LlamaFinanceChatAdapter } from '../src/finance-chat/service/llama-finance-chat-adapter.service';

import { makeFakeLlamaChatContext } from './fixture/fake-llama-chat-context';
import { buildFinanceChatRequest } from './fixture/finance-chat-request';
import { inertDbLayer } from './fixture/inert-db-layer';
import { mockChatServiceLayer } from './fixture/mock-chat-service-layer';

import type { LlamaChatContext } from '../src/ai/interface/llama-chat-context.type';
import type { FakeCompletionStepInterface } from './fixture/fake-llama-chat-context';
import type { FinanceChatRequestInterface } from '@budgie/finance-chat';

vi.mock('react-native', () => import('./fixture/react-native-module'));

vi.mock('expo-constants', () => import('./fixture/expo-constants-module'));

vi.mock('../src/ai/service/ai-model-download.service', () => import('./fixture/ai-model-download-service-module'));
vi.mock('../src/ai/service/chat.service', () => import('./fixture/chat-service-module'));

const downloadLayer = Layer.mock(AiModelDownloadService)({ modelPath: () => null });

const chatLayerOf = (
    useContext: <Value, Failure, Requirements>(
        use: (context: LlamaChatContext) => Effect.Effect<Value, Failure, Requirements>
    ) => Effect.Effect<Value, Failure | AiNotReadyError, Requirements>
) => mockChatServiceLayer(downloadLayer, { useContext }, true);

const notReadyChatLayer = chatLayerOf(() => AiNotReadyError.make({ subsystem: AiSubsystemNameEnum.CHAT }));

const ACTIVITY = { type: FinanceChatEventEnum.TEXT_SNAPSHOT, text: '' };

const TOOL_CALL_ARGUMENTS = '{"period":"THIS_MONTH"}';

const REQUEST = buildFinanceChatRequest(BUDGIE_LITE_FINANCE_CHAT_PROFILE, { type: 'object', properties: {}, additionalProperties: false });

const toolCallStep = (id?: string): FakeCompletionStepInterface => ({
    result: {
        tool_calls: [
            {
                type: 'function',
                function: { name: FinanceChatToolEnum.SPENDING_SUMMARY, arguments: TOOL_CALL_ARGUMENTS },
                ...(id ? { id } : {})
            }
        ]
    }
});

const answerStep = (content: string): FakeCompletionStepInterface => ({ result: { content } });

const setup = (steps: readonly FakeCompletionStepInterface[], promptTokens?: number) => {
    const fake = makeFakeLlamaChatContext(steps, promptTokens);
    const permit = Semaphore.makeUnsafe(1);
    const executed: { name: string; argumentsJson: string }[] = [];
    const executeTool = (name: string, argumentsJson: string) =>
        Effect.sync(() => {
            executed.push({ name, argumentsJson });

            return 'total: €170.00';
        });
    const layer = Layer.effect(LlamaFinanceChatAdapter, LlamaFinanceChatAdapter.make).pipe(
        Layer.provide(chatLayerOf(use => permit.withPermit(use(fake.context)))),
        Layer.provideMerge(inertDbLayer)
    );

    return { fake, permit, executed, executeTool, layer };
};

const runRespond = (
    steps: readonly FakeCompletionStepInterface[],
    promptTokens?: number,
    request: FinanceChatRequestInterface = REQUEST
) => {
    const { fake, executed, executeTool, layer } = setup(steps, promptTokens);
    const collect = Effect.flatMap(LlamaFinanceChatAdapter, adapter => Stream.runCollect(adapter.respond(request, executeTool))).pipe(
        Effect.provide(layer)
    );

    return { fake, executed, collect };
};

describe('LlamaFinanceChatAdapter', () => {
    it.effect('reports the Qwen profile sized to the chat context', () =>
        Effect.gen(function* () {
            const { layer } = setup([]);
            const adapter = yield* LlamaFinanceChatAdapter.pipe(Effect.provide(layer));
            const profile = yield* adapter.profile.pipe(Effect.provide(layer));

            expect(profile).toEqual(BUDGIE_LITE_FINANCE_CHAT_PROFILE);
            expect(profile.contextTokens).toBe(CHAT_CONTEXT_SIZE);
        })
    );

    it.effect('signals activity without sending model prose and passes native tool calling parameters', () =>
        Effect.gen(function* () {
            const { fake, collect } = runRespond([{ partials: ['You spent'], result: { content: 'You spent €170.00.' } }]);

            const events = yield* collect;
            const [params] = fake.completions;

            expect(events).toEqual([ACTIVITY, ACTIVITY]);
            expect(params).toMatchObject({
                jinja: true,
                parallel_tool_calls: false,
                enable_thinking: false,
                reasoning_format: 'none',
                tool_choice: 'auto',
                n_predict: BUDGIE_LITE_FINANCE_CHAT_PROFILE.answerReserveTokens
            });
            expect(params.messages?.map(message => message.role)).toEqual(['system', 'user']);
            expect(params.messages?.[0]).toEqual({ role: 'system', content: REQUEST.instructions });
            expect(params.tools).toEqual([
                {
                    type: 'function',
                    function: {
                        name: FinanceChatToolEnum.SPENDING_SUMMARY,
                        description: 'Total spending for a period.',
                        parameters: { type: 'object', properties: {}, additionalProperties: false }
                    }
                }
            ]);
            expect(params.stop).toEqual(STOP_TOKENS);
            expect(params.stop).not.toBe(STOP_TOKENS);
        })
    );

    it.effect('runs a tool call and feeds the result back with the call id', () =>
        Effect.gen(function* () {
            const { fake, executed, collect } = runRespond([toolCallStep('call_a'), answerStep('You spent €170.00.')]);

            const events = yield* collect;
            const secondRound = fake.completions[1].messages ?? [];

            expect(events).toEqual([
                ACTIVITY,
                { type: FinanceChatEventEnum.TOOL_STARTED, tool: FinanceChatToolEnum.SPENDING_SUMMARY },
                ACTIVITY
            ]);
            expect(executed).toEqual([{ name: FinanceChatToolEnum.SPENDING_SUMMARY, argumentsJson: TOOL_CALL_ARGUMENTS }]);
            expect(secondRound.slice(-2)).toEqual([
                {
                    role: 'assistant',
                    content: '',
                    tool_calls: [
                        {
                            type: 'function',
                            id: 'call_a',
                            function: { name: FinanceChatToolEnum.SPENDING_SUMMARY, arguments: TOOL_CALL_ARGUMENTS }
                        }
                    ]
                },
                { role: 'tool', content: 'total: €170.00', tool_call_id: 'call_a' }
            ]);
        })
    );

    it.effect('generates a call id when the model gives none', () =>
        Effect.gen(function* () {
            const { fake, collect } = runRespond([toolCallStep(), answerStep('Done.')]);

            yield* collect;

            expect(fake.completions[1].messages?.at(-1)).toMatchObject({ role: 'tool', tool_call_id: 'call_0' });
        })
    );

    it.effect('stops at the tool limit without generating a prose-only round', () =>
        Effect.gen(function* () {
            const { fake, collect } = runRespond([toolCallStep('a'), toolCallStep('b'), toolCallStep('c')]);

            yield* collect;

            expect(fake.completions.map(params => params.tool_choice)).toEqual(['auto', 'auto', 'auto']);
        })
    );

    it.effect('signals activity for each partial without exposing markup, thinking or text', () =>
        Effect.gen(function* () {
            const { collect } = runRespond([
                {
                    partials: [
                        '<think>checking tools',
                        '<think>checking tools</think>',
                        '<tool_call>{"name":"SPENDING_SUMMARY"',
                        '{"name":"SPENDING_SUMMARY"}',
                        '<think>done</think>\nYou spent €170.00.'
                    ],
                    result: { content: '<think>done</think>\nYou spent €170.00.' }
                }
            ]);

            const events = yield* collect;

            expect(events).toEqual([ACTIVITY, ACTIVITY, ACTIVITY, ACTIVITY, ACTIVITY, ACTIVITY]);
        })
    );

    it.effect('recovers bare JSON and tagged tool calls from content when under tool budget', () =>
        Effect.gen(function* () {
            const requestWithRunway: FinanceChatRequestInterface = {
                ...REQUEST,
                tools: [
                    ...REQUEST.tools,
                    {
                        name: FinanceChatToolEnum.MONEY_CHECK,
                        description: 'Net worth and runway.',
                        parameters: { type: 'object', properties: {}, additionalProperties: false }
                    }
                ]
            };
            const { executed, collect } = runRespond(
                [
                    answerStep('<think>{"name":"SPENDING_SUMMARY"}</think>{"name": "MONEY_CHECK"}'),
                    answerStep('<tool_call>{"name":"SPENDING_SUMMARY"}</tool_call>'),
                    answerStep('Your net worth is €5,000 and you spent €170.00.')
                ],
                undefined,
                requestWithRunway
            );

            const events = yield* collect;

            expect(executed).toEqual([
                { name: FinanceChatToolEnum.MONEY_CHECK, argumentsJson: '{}' },
                { name: FinanceChatToolEnum.SPENDING_SUMMARY, argumentsJson: '{}' }
            ]);
            expect(events).toEqual([
                ACTIVITY,
                { type: FinanceChatEventEnum.TOOL_STARTED, tool: FinanceChatToolEnum.MONEY_CHECK },
                ACTIVITY,
                { type: FinanceChatEventEnum.TOOL_STARTED, tool: FinanceChatToolEnum.SPENDING_SUMMARY },
                ACTIVITY
            ]);
        })
    );

    it.effect.each(['', '[Main] has €170.00.', '{"name":"UNKNOWN_TOOL"}', '[{"name":"UNKNOWN_TOOL","arguments":{}}]'])(
        'ends without a tool or model answer for unsupported output %s',
        content =>
            Effect.gen(function* () {
                const { collect, executed } = runRespond([answerStep(content)]);

                expect(yield* collect).toEqual([ACTIVITY]);
                expect(executed).toEqual([]);
            })
    );

    it.effect('fails with a context error when the model reports a full context or a truncated prompt', () =>
        Effect.gen(function* () {
            const full = yield* Effect.flip(runRespond([{ result: { context_full: true } }]).collect);
            const truncated = yield* Effect.flip(runRespond([{ result: { truncated: true, content: 'cut' } }]).collect);
            const rejected = yield* Effect.flip(runRespond([{ rejection: 'Context is full' }]).collect);

            for (const error of [full, truncated, rejected]) {
                expect(error).toMatchObject({ _tag: 'ChatContextExceededError' });
            }
        })
    );

    it.effect('rejects a prompt that cannot leave room for the answer before running the model', () =>
        Effect.gen(function* () {
            const { fake, collect } = runRespond(
                [answerStep('never')],
                CHAT_CONTEXT_SIZE - BUDGIE_LITE_FINANCE_CHAT_PROFILE.answerReserveTokens + 1
            );

            const error = yield* Effect.flip(collect);

            expect(error).toMatchObject({ _tag: 'ChatContextExceededError' });
            expect(fake.completions).toEqual([]);
        })
    );

    it.effect('reports the model as not ready when the native layer was interrupted without a request', () =>
        Effect.gen(function* () {
            const error = yield* Effect.flip(runRespond([{ result: { interrupted: true } }]).collect);

            expect(error).toMatchObject({ _tag: 'ChatModelUnavailableError', reason: AiModelUnavailableReasonEnum.MODEL_NOT_READY });
        })
    );

    it.live.each([{ isStopRejected: false }, { isStopRejected: true }])(
        'holds the model permit until the native completion settles on interruption ($isStopRejected)',
        ({ isStopRejected }) =>
            Effect.gen(function* () {
                const { fake, permit, executeTool, layer } = setup([{ isPending: true, isStopRejected }]);
                const adapter = yield* LlamaFinanceChatAdapter.pipe(Effect.provide(layer));
                const fiber = yield* Stream.runDrain(adapter.respond(REQUEST, executeTool)).pipe(Effect.provide(layer), Effect.forkChild);

                yield* Effect.sleep('20 millis');
                yield* fiber.pipe(Fiber.interrupt, Effect.forkChild);
                yield* Effect.forkChild(
                    permit.withPermit(
                        Effect.sync(() => {
                            fake.events.push('permit-acquired');
                        })
                    )
                );
                yield* Effect.sleep('150 millis');

                expect(fake.state.stopCount).toBe(1);
                expect(fake.events).toEqual(['settled', 'permit-acquired']);
            })
    );

    it.effect('counts tokens natively when the model is ready and estimates when it is not', () =>
        Effect.gen(function* () {
            const ready = setup([], 7);
            const readyAdapter = yield* LlamaFinanceChatAdapter.pipe(Effect.provide(ready.layer));
            const notReadyLayer = Layer.effect(LlamaFinanceChatAdapter, LlamaFinanceChatAdapter.make).pipe(
                Layer.provide(notReadyChatLayer),
                Layer.provideMerge(inertDbLayer)
            );
            const notReadyAdapter = yield* LlamaFinanceChatAdapter.pipe(Effect.provide(notReadyLayer));

            expect(yield* readyAdapter.countTokens('hello').pipe(Effect.provide(ready.layer))).toBe(7);
            expect(yield* notReadyAdapter.countTokens('123456789').pipe(Effect.provide(notReadyLayer))).toBe(3);
        })
    );

    it.effect('fails with a model-not-ready error when the chat model is not loaded', () =>
        Effect.gen(function* () {
            const layer = Layer.effect(LlamaFinanceChatAdapter, LlamaFinanceChatAdapter.make).pipe(
                Layer.provide(notReadyChatLayer),
                Layer.provideMerge(inertDbLayer)
            );
            const adapter = yield* LlamaFinanceChatAdapter.pipe(Effect.provide(layer));

            const error = yield* Effect.flip(
                adapter.respond(REQUEST, () => Effect.succeed('')).pipe(Stream.runCollect, Effect.provide(layer))
            );

            expect(error).toMatchObject({ _tag: 'ChatModelUnavailableError', reason: AiModelUnavailableReasonEnum.MODEL_NOT_READY });
        })
    );
});
