import {
    ChatModelUnavailableReasonEnum,
    FinanceChatEventEnum,
    FinanceChatRoleEnum,
    FinanceChatToolEnum,
    QWEN_1_7B_FINANCE_CHAT_PROFILE
} from '@budgie/ai';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';
import * as Layer from 'effect/Layer';
import * as Atom from 'effect/reactivity/Atom';
import * as Semaphore from 'effect/Semaphore';
import * as Stream from 'effect/Stream';
import { vi } from 'vitest';

import { AiSubsystemNameEnum } from '../src/ai/enum/ai-subsystem-name.enum';
import { AiSubsystemStatusEnum } from '../src/ai/enum/ai-subsystem-status.enum';
import { AiNotReadyError } from '../src/ai/error/ai-not-ready.error';
import { AiModelDownloadService } from '../src/ai/service/ai-model-download.service';
import { ChatService } from '../src/ai/service/chat.service';
import { LlamaModelService } from '../src/ai/service/llama-model.service';
import { CHAT_CONTEXT_SIZE, STOP_TOKENS } from '../src/ai/utils/ai-constants.util';
import { LlamaFinanceChatAdapter } from '../src/finance-chat/service/llama-finance-chat-adapter.service';

import { makeFakeLlamaChatContext } from './fixture/fake-llama-chat-context';
import { inertDbLayer } from './fixture/inert-db-layer';

import type { LlamaChatContext } from '../src/ai/interface/llama-chat-context.type';
import type { LlamaSubsystemSnapshotInterface } from '../src/ai/interface/llama-subsystem-snapshot.interface';
import type { FakeCompletionStepInterface } from './fixture/fake-llama-chat-context';
import type { FinanceChatRequestInterface } from '@budgie/ai';

vi.mock('react-native', () => ({
    AppState: { currentState: 'background', addEventListener: () => ({ remove: () => undefined }) }
}));

vi.mock('expo-constants', () => ({ default: { expoConfig: { extra: {} } } }));

const { tagModule } = vi.hoisted(() => ({
    tagModule: async (name: string) => {
        const Context = await import('effect/Context');
        const Layer = await import('effect/Layer');

        return Object.assign(Context.Service<object>(`test/${name}`), { layer: Layer.empty });
    }
}));

vi.mock('../src/ai/service/ai-model-download.service', async () => ({ AiModelDownloadService: await tagModule('Download') }));
vi.mock('../src/ai/service/chat.service', async () => ({ ChatService: await tagModule('Chat') }));

const downloadLayer = Layer.mock(AiModelDownloadService)({ modelPath: () => null });

const chatLayerOf = (
    useContext: <Value, Failure, Requirements>(
        use: (context: LlamaChatContext) => Effect.Effect<Value, Failure, Requirements>
    ) => Effect.Effect<Value, Failure | AiNotReadyError, Requirements>
) =>
    Layer.unwrap(
        Effect.map(AiModelDownloadService, download =>
            Layer.mock(ChatService)({
                useContext,
                isReady: true,
                model: new LlamaModelService(
                    {
                        name: AiSubsystemNameEnum.CHAT,
                        contextSize: 1,
                        embedding: false,
                        snapshot: Atom.make<LlamaSubsystemSnapshotInterface>({ status: AiSubsystemStatusEnum.IDLE, errorMessage: null })
                    },
                    download
                )
            })
        )
    ).pipe(Layer.provide(downloadLayer));

const notReadyChatLayer = chatLayerOf(() => AiNotReadyError.make({ subsystem: AiSubsystemNameEnum.CHAT }));

const TOOL_CALL_ARGUMENTS = '{"period":"THIS_MONTH"}';

const REQUEST: FinanceChatRequestInterface = {
    instructions: 'You are a finance assistant.',
    history: [
        { role: FinanceChatRoleEnum.USER, content: 'first question' },
        { role: FinanceChatRoleEnum.ASSISTANT, content: 'first answer' }
    ],
    question: 'How much did I spend this month?',
    tools: [
        {
            name: FinanceChatToolEnum.SPENDING_SUMMARY,
            description: 'Total spending for a period.',
            parameters: { type: 'object', properties: {}, additionalProperties: false }
        }
    ],
    profile: QWEN_1_7B_FINANCE_CHAT_PROFILE
};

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

const runRespond = (steps: readonly FakeCompletionStepInterface[], promptTokens?: number) => {
    const { fake, executed, executeTool, layer } = setup(steps, promptTokens);
    const collect = Effect.flatMap(LlamaFinanceChatAdapter, adapter => Stream.runCollect(adapter.respond(REQUEST, executeTool))).pipe(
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

            expect(profile).toEqual(QWEN_1_7B_FINANCE_CHAT_PROFILE);
            expect(profile.contextTokens).toBe(CHAT_CONTEXT_SIZE);
        })
    );

    it.effect('answers directly, streams provisional text and passes native tool calling parameters', () =>
        Effect.gen(function* () {
            const { fake, collect } = runRespond([{ partials: ['You spent'], result: { content: 'You spent €170.00.' } }]);

            const events = yield* collect;
            const [params] = fake.completions;

            expect(events).toEqual([
                { type: FinanceChatEventEnum.TEXT_SNAPSHOT, text: 'You spent' },
                { type: FinanceChatEventEnum.ANSWER_DONE, text: 'You spent €170.00.' }
            ]);
            expect(params).toMatchObject({
                jinja: true,
                parallel_tool_calls: false,
                enable_thinking: false,
                reasoning_format: 'auto',
                tool_choice: 'auto',
                n_predict: QWEN_1_7B_FINANCE_CHAT_PROFILE.answerReserveTokens
            });
            expect(params.messages?.map(message => message.role)).toEqual(['system', 'user', 'assistant', 'user']);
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

    it.effect('runs a tool call, feeds the result back with the call id and answers', () =>
        Effect.gen(function* () {
            const { fake, executed, collect } = runRespond([toolCallStep('call_a'), answerStep('You spent €170.00.')]);

            const events = yield* collect;
            const secondRound = fake.completions[1].messages ?? [];

            expect(events).toEqual([
                { type: FinanceChatEventEnum.TEXT_SNAPSHOT, text: '' },
                { type: FinanceChatEventEnum.TOOL_STARTED, tool: FinanceChatToolEnum.SPENDING_SUMMARY },
                { type: FinanceChatEventEnum.ANSWER_DONE, text: 'You spent €170.00.' }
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

    it.effect('turns tool choice off after three tool calls so the model must answer', () =>
        Effect.gen(function* () {
            const { fake, collect } = runRespond([toolCallStep('a'), toolCallStep('b'), toolCallStep('c'), answerStep('Final.')]);

            yield* collect;

            expect(fake.completions.map(params => params.tool_choice)).toEqual(['auto', 'auto', 'auto', 'none']);
        })
    );

    it.effect('fails with unparsable tool arguments when the answer is empty or still contains raw tool markup', () =>
        Effect.gen(function* () {
            const empty = yield* Effect.flip(runRespond([answerStep('')]).collect);
            const markup = yield* Effect.flip(runRespond([answerStep('<tool_call>{"name":"SPENDING_SUMMARY"}</tool_call>')]).collect);

            expect(empty).toMatchObject({ _tag: 'FinanceToolArgumentsError', tool: null });
            expect(markup).toMatchObject({ _tag: 'FinanceToolArgumentsError', tool: null });
        })
    );

    it.effect('fails with a context error when the model reports a full context or a truncated prompt', () =>
        Effect.gen(function* () {
            const full = yield* Effect.flip(runRespond([{ result: { context_full: true } }]).collect);
            const truncated = yield* Effect.flip(runRespond([{ result: { truncated: true, content: 'cut' } }]).collect);
            const rejected = yield* Effect.flip(runRespond([{ rejection: 'Context is full' }]).collect);

            for (const error of [full, truncated, rejected]) {
                expect(error).toMatchObject({ _tag: 'ChatContextExceededError', contextTokens: CHAT_CONTEXT_SIZE });
            }
        })
    );

    it.effect('rejects a prompt that cannot leave room for the answer before running the model', () =>
        Effect.gen(function* () {
            const { fake, collect } = runRespond(
                [answerStep('never')],
                CHAT_CONTEXT_SIZE - QWEN_1_7B_FINANCE_CHAT_PROFILE.answerReserveTokens + 1
            );

            const error = yield* Effect.flip(collect);

            expect(error).toMatchObject({ _tag: 'ChatContextExceededError' });
            expect(fake.completions).toEqual([]);
        })
    );

    it.effect('reports the model as not ready when the native layer was interrupted without a request', () =>
        Effect.gen(function* () {
            const error = yield* Effect.flip(runRespond([{ result: { interrupted: true } }]).collect);

            expect(error).toMatchObject({ _tag: 'ChatModelUnavailableError', reason: ChatModelUnavailableReasonEnum.MODEL_NOT_READY });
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

    it.live('does not stop the native completion when interrupted after the round already settled', () =>
        Effect.gen(function* () {
            const { fake, layer } = setup([toolCallStep('call_a')]);
            const adapter = yield* LlamaFinanceChatAdapter.pipe(Effect.provide(layer));
            const fiber = yield* Stream.runDrain(adapter.respond(REQUEST, () => Effect.never)).pipe(
                Effect.provide(layer),
                Effect.forkChild
            );

            yield* Effect.sleep('20 millis');
            yield* Fiber.interrupt(fiber);

            expect(fake.state.settleCount).toBe(0);
            expect(fake.state.stopCount).toBe(0);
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

            expect(error).toMatchObject({ _tag: 'ChatModelUnavailableError', reason: ChatModelUnavailableReasonEnum.MODEL_NOT_READY });
        })
    );
});
