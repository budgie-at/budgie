import {
    ChatContextExceededError,
    ChatModelUnavailableError,
    ChatModelUnavailableReasonEnum,
    FINANCE_CHAT_CHARACTERS_PER_TOKEN,
    FINANCE_CHAT_MAX_TOOL_CALLS,
    FinanceChatEventEnum,
    FinanceChatRoleEnum,
    FinanceToolArgumentsError,
    QWEN_1_7B_FINANCE_CHAT_PROFILE,
    stripThinkingTags
} from '@budgie/ai';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Queue from 'effect/Queue';
import * as Stream from 'effect/Stream';

import { emptyFn, getErrorMessage, isNotEmptyArray, isNotEmptyString } from '@rnw-community/shared';

import { NativeCallError } from '../../@generic/error/native-call.error';
import { ChatService } from '../../ai/service/chat.service';
import { FINANCE_CHAT_SAMPLING, FINANCE_CHAT_TEXT_RESET, STOP_TOKENS } from '../../ai/utils/ai-constants.util';

import type { AiNotReadyError } from '../../ai/error/ai-not-ready.error';
import type { LlamaChatContext } from '../../ai/interface/llama-chat-context.type';
import type { LlamaAssistantToolMessageInterface } from '../interface/llama-assistant-tool-message.interface';
import type { LlamaConversationInterface } from '../interface/llama-conversation.interface';
import type { LlamaToolCallInterface } from '../interface/llama-tool-call.interface';
import type { LlamaToolResultMessageInterface } from '../interface/llama-tool-result-message.interface';
import type { LlamaFinanceMessage } from '../type/llama-finance-message.type';
import type { FinanceChatModelError, FinanceChatModelEvent, FinanceChatRequestInterface, FinanceChatToolSpecInterface } from '@budgie/ai';
import type { Db } from '@budgie/contracts';

export class LlamaFinanceChatAdapter extends Context.Service<LlamaFinanceChatAdapter>()('@budgie/app/LlamaFinanceChatAdapter', {
    make: Effect.gen(function* () {
        const chatService = yield* ChatService;
        const contextFullPattern = /context is full/iu;
        const toLlamaRole = {
            [FinanceChatRoleEnum.USER]: 'user',
            [FinanceChatRoleEnum.ASSISTANT]: 'assistant'
        } as const satisfies Record<FinanceChatRoleEnum, string>;

        const estimateTokens = (text: string): number => Math.ceil(text.length / FINANCE_CHAT_CHARACTERS_PER_TOKEN);

        const toToolDefinitions = (tools: readonly FinanceChatToolSpecInterface[]) =>
            tools.map(tool => ({
                type: 'function',
                function: { name: tool.name, description: tool.description, parameters: tool.parameters }
            }));

        const buildInitialMessages = (request: FinanceChatRequestInterface): readonly LlamaFinanceMessage[] => [
            { role: 'system', content: request.instructions },
            ...request.history.map(message => ({ role: toLlamaRole[message.role], content: message.content })),
            { role: 'user', content: request.question }
        ];

        const buildNativeOptions = (request: FinanceChatRequestInterface, toolCallsDone: number) =>
            ({
                jinja: true,
                parallel_tool_calls: false,
                enable_thinking: false,
                reasoning_format: 'auto',
                tools: toToolDefinitions(request.tools),
                tool_choice: toolCallsDone < FINANCE_CHAT_MAX_TOOL_CALLS ? 'auto' : 'none'
            }) as const;

        const completeRound = (
            context: LlamaChatContext,
            params: Parameters<LlamaChatContext['completion']>[0],
            contextTokens: number,
            onPartial: (text: string) => void
        ) =>
            Effect.callback<Awaited<ReturnType<LlamaChatContext['completion']>>, ChatContextExceededError>(resume => {
                const state = { isSettled: false };
                const completion = context.completion(params, data => {
                    if (isNotEmptyString(data.content)) {
                        onPartial(data.content);
                    }
                });
                const settled = completion.then(
                    result => {
                        state.isSettled = true;

                        return void resume(Effect.succeed(result));
                    },
                    (cause: unknown) => {
                        state.isSettled = true;

                        return void resume(
                            contextFullPattern.test(getErrorMessage(cause))
                                ? ChatContextExceededError.make({ contextTokens })
                                : Effect.die(cause)
                        );
                    }
                );

                return Effect.suspend(() =>
                    state.isSettled
                        ? Effect.void
                        : Effect.tryPromise({ try: () => context.stopCompletion(), catch: cause => NativeCallError.make({ cause }) }).pipe(
                              Effect.ignore,
                              Effect.andThen(Effect.promise(() => settled.then(emptyFn, emptyFn)))
                          )
                );
            });

        const runRound = Effect.fnUntraced(function* (
            conversation: LlamaConversationInterface,
            messages: readonly LlamaFinanceMessage[],
            toolCallsDone: number
        ) {
            const { request, queue } = conversation;
            const { answerReserveTokens, contextTokens } = request.profile;
            const nativeOptions = buildNativeOptions(request, toolCallsDone);
            const partial: { last: string | null } = { last: null };

            return yield* chatService.useContext(context =>
                Effect.gen(function* () {
                    const formatted = yield* Effect.promise(() => context.getFormattedChat([...messages], null, nativeOptions));
                    const { tokens } = yield* Effect.promise(() => context.tokenize(formatted.prompt));

                    if (tokens.length + answerReserveTokens > contextTokens) {
                        return yield* ChatContextExceededError.make({ contextTokens });
                    }

                    return yield* completeRound(
                        context,
                        {
                            messages: [...messages],
                            ...nativeOptions,
                            n_predict: answerReserveTokens,
                            stop: [...STOP_TOKENS],
                            ...FINANCE_CHAT_SAMPLING
                        },
                        contextTokens,
                        text => {
                            if (text !== partial.last) {
                                partial.last = text;
                                Queue.offerUnsafe(queue, { type: FinanceChatEventEnum.TEXT_SNAPSHOT, text });
                            }
                        }
                    );
                })
            );
        });

        const converse = (
            conversation: LlamaConversationInterface,
            messages: readonly LlamaFinanceMessage[],
            toolCallsDone: number
        ): Effect.Effect<void, FinanceChatModelError | AiNotReadyError, Db> =>
            Effect.gen(function* () {
                const { request, executeTool, queue } = conversation;
                const { contextTokens } = request.profile;
                const result = yield* runRound(conversation, messages, toolCallsDone);

                if (result.interrupted) {
                    return yield* ChatModelUnavailableError.make({ reason: ChatModelUnavailableReasonEnum.MODEL_NOT_READY });
                }

                if (result.context_full || result.truncated) {
                    return yield* ChatContextExceededError.make({ contextTokens });
                }

                if (isNotEmptyArray(result.tool_calls) && toolCallsDone < FINANCE_CHAT_MAX_TOOL_CALLS) {
                    const toolCalls = result.tool_calls.map((call, index): LlamaToolCallInterface => ({
                        type: 'function',
                        id: call.id ?? `call_${toolCallsDone + index}`,
                        function: call.function
                    }));

                    Queue.offerUnsafe(queue, { type: FinanceChatEventEnum.TEXT_SNAPSHOT, text: FINANCE_CHAT_TEXT_RESET });

                    const toolMessages = yield* Effect.forEach(toolCalls, call =>
                        Effect.sync(() =>
                            Queue.offerUnsafe(queue, { type: FinanceChatEventEnum.TOOL_STARTED, tool: call.function.name })
                        ).pipe(
                            Effect.andThen(executeTool(call.function.name, call.function.arguments)),
                            Effect.map((output): LlamaToolResultMessageInterface => ({
                                role: 'tool',
                                content: output,
                                tool_call_id: call.id
                            }))
                        )
                    );
                    const assistantMessage: LlamaAssistantToolMessageInterface = {
                        role: 'assistant',
                        content: FINANCE_CHAT_TEXT_RESET,
                        tool_calls: toolCalls
                    };

                    return yield* converse(
                        conversation,
                        [...messages, assistantMessage, ...toolMessages],
                        toolCallsDone + toolCalls.length
                    );
                }

                const answer = stripThinkingTags(result.content);

                if (!isNotEmptyString(answer) || answer.includes('<tool_call>')) {
                    return yield* FinanceToolArgumentsError.make({ tool: null });
                }

                Queue.offerUnsafe(queue, { type: FinanceChatEventEnum.ANSWER_DONE, text: answer });
            });

        return {
            profile: Effect.succeed(QWEN_1_7B_FINANCE_CHAT_PROFILE),

            respond: (request: FinanceChatRequestInterface, executeTool: LlamaConversationInterface['executeTool']) =>
                Stream.callback<FinanceChatModelEvent, FinanceChatModelError, Db>(queue =>
                    converse({ request, executeTool, queue }, buildInitialMessages(request), 0).pipe(
                        Effect.catchTags({
                            AiNotReadyError: () =>
                                ChatModelUnavailableError.make({ reason: ChatModelUnavailableReasonEnum.MODEL_NOT_READY })
                        }),
                        Effect.andThen(Queue.end(queue))
                    )
                ),

            countTokens: (text: string) =>
                chatService
                    .useContext(context => Effect.promise(() => context.tokenize(text)))
                    .pipe(
                        Effect.map(({ tokens }) => tokens.length),
                        Effect.catchTags({ AiNotReadyError: () => Effect.succeed(estimateTokens(text)) })
                    )
        };
    })
}) {
    static readonly layer = Layer.effect(LlamaFinanceChatAdapter, LlamaFinanceChatAdapter.make).pipe(Layer.provide([ChatService.layer]));
}
