import { AiModelUnavailableReasonEnum } from '@budgie/contracts';
import {
    ChatContextExceededError,
    ChatModelUnavailableError,
    estimateFinanceChatTokens,
    extractFinanceToolCalls,
    FINANCE_CHAT_MAX_TOOL_CALLS,
    FinanceChatEventEnum,
    FinanceChatRoleEnum,
    FinanceToolArgumentsError,
    isPendingFinanceToolCallStream,
    isRawFinanceToolCallOutput,
    QWEN_1_7B_FINANCE_CHAT_PROFILE,
    runFinanceToolCalls,
    stripFinanceChatThinking
} from '@budgie/finance-chat';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Queue from 'effect/Queue';
import * as Stream from 'effect/Stream';

import { emptyFn, getErrorMessage, isDefined, isNotEmptyArray, isNotEmptyString } from '@rnw-community/shared';

import { NativeCallError } from '../../@generic/error/native-call.error';
import { ChatService } from '../../ai/service/chat.service';
import { FINANCE_CHAT_SAMPLING, FINANCE_CHAT_TEXT_RESET, STOP_TOKENS } from '../../ai/utils/ai-constants.util';

import type { AiNotReadyError } from '../../ai/error/ai-not-ready.error';
import type { LlamaChatContext } from '../../ai/interface/llama-chat-context.type';
import type { LlamaAssistantToolMessageInterface } from '../interface/llama-assistant-tool-message.interface';
import type { LlamaConversationInterface } from '../interface/llama-conversation.interface';
import type { LlamaToolCallInterface } from '../interface/llama-tool-call.interface';
import type { LlamaFinanceMessage } from '../type/llama-finance-message.type';
import type { Db } from '@budgie/contracts';
import type {
    FinanceChatModelError,
    FinanceChatModelEvent,
    FinanceChatRequestInterface,
    FinanceChatToolSpecInterface
} from '@budgie/finance-chat';

export class LlamaFinanceChatAdapter extends Context.Service<LlamaFinanceChatAdapter>()('@budgie/app/LlamaFinanceChatAdapter', {
    make: Effect.gen(function* () {
        const chatService = yield* ChatService;
        const contextFullPattern = /context is full/iu;
        const toLlamaRole = {
            [FinanceChatRoleEnum.USER]: 'user',
            [FinanceChatRoleEnum.ASSISTANT]: 'assistant'
        } as const satisfies Record<FinanceChatRoleEnum, string>;

        const toToolDefinitions = (tools: readonly FinanceChatToolSpecInterface[]) =>
            tools.map(tool => ({
                type: 'function',
                function: { name: tool.name, description: tool.description, parameters: tool.parameters }
            }));

        const buildInitialMessages = (request: FinanceChatRequestInterface): readonly LlamaFinanceMessage[] => [
            { role: 'system', content: `${request.instructions}\n/no_think` },
            ...request.history.map(message => ({ role: toLlamaRole[message.role], content: message.content })),
            { role: 'user', content: request.question }
        ];

        const buildNativeOptions = (request: FinanceChatRequestInterface, toolCallsDone: number) =>
            ({
                jinja: true,
                parallel_tool_calls: false,
                enable_thinking: false,
                reasoning_format: 'none',
                tools: toToolDefinitions(request.tools),
                tool_choice: toolCallsDone < FINANCE_CHAT_MAX_TOOL_CALLS ? 'auto' : 'none'
            }) as const;

        const resolveToolCalls = (
            request: FinanceChatRequestInterface,
            result: Awaited<ReturnType<LlamaChatContext['completion']>>,
            toolCallsDone: number
        ): readonly LlamaToolCallInterface[] => {
            if (toolCallsDone >= FINANCE_CHAT_MAX_TOOL_CALLS) {
                return [];
            }

            if (isNotEmptyArray(result.tool_calls)) {
                return result.tool_calls.map((call, index): LlamaToolCallInterface => ({
                    type: 'function',
                    id: call.id ?? `call_${toolCallsDone + index}`,
                    function: call.function
                }));
            }

            return extractFinanceToolCalls(
                stripFinanceChatThinking(result.content),
                request.tools.map(tool => tool.name)
            ).map((call, index): LlamaToolCallInterface => ({
                type: 'function',
                id: `call_${toolCallsDone + index}`,
                function: { name: call.name, arguments: call.argumentsJson }
            }));
        };

        const completeRound = (
            context: LlamaChatContext,
            params: Parameters<LlamaChatContext['completion']>[0],
            onPartial: (text: string | undefined) => void
        ) =>
            Effect.callback<Awaited<ReturnType<LlamaChatContext['completion']>>, ChatContextExceededError>(resume => {
                const completion = context.completion(params, data => {
                    onPartial(data.content);
                });
                const settled = completion.then(
                    result => void resume(Effect.succeed(result)),
                    (cause: unknown) =>
                        void resume(contextFullPattern.test(getErrorMessage(cause)) ? ChatContextExceededError.make() : Effect.die(cause))
                );

                return Effect.tryPromise({ try: () => context.stopCompletion(), catch: cause => NativeCallError.make({ cause }) }).pipe(
                    Effect.ignore,
                    Effect.andThen(Effect.promise(() => settled.then(emptyFn, emptyFn)))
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
                        return yield* ChatContextExceededError.make();
                    }

                    Queue.offerUnsafe(queue, { type: FinanceChatEventEnum.TEXT_SNAPSHOT, text: partial.last ?? FINANCE_CHAT_TEXT_RESET });

                    return yield* completeRound(
                        context,
                        {
                            messages: [...messages],
                            ...nativeOptions,
                            n_predict: answerReserveTokens,
                            stop: [...STOP_TOKENS],
                            ...FINANCE_CHAT_SAMPLING
                        },
                        text => {
                            if (!isDefined(text)) {
                                Queue.offerUnsafe(queue, {
                                    type: FinanceChatEventEnum.TEXT_SNAPSHOT,
                                    text: partial.last ?? FINANCE_CHAT_TEXT_RESET
                                });

                                return;
                            }

                            if (isPendingFinanceToolCallStream(text)) {
                                partial.last = null;
                                Queue.offerUnsafe(queue, { type: FinanceChatEventEnum.TEXT_SNAPSHOT, text: FINANCE_CHAT_TEXT_RESET });

                                return;
                            }

                            const cleaned = stripFinanceChatThinking(text).trimStart();

                            if (isNotEmptyString(cleaned)) {
                                partial.last = cleaned;
                                Queue.offerUnsafe(queue, { type: FinanceChatEventEnum.TEXT_SNAPSHOT, text: cleaned });

                                return;
                            }

                            partial.last = null;
                            Queue.offerUnsafe(queue, { type: FinanceChatEventEnum.TEXT_SNAPSHOT, text: FINANCE_CHAT_TEXT_RESET });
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
                const { executeTool, queue } = conversation;
                const result = yield* runRound(conversation, messages, toolCallsDone);

                if (result.interrupted) {
                    return yield* ChatModelUnavailableError.make({ reason: AiModelUnavailableReasonEnum.MODEL_NOT_READY });
                }

                if (result.context_full || result.truncated) {
                    return yield* ChatContextExceededError.make();
                }

                const toolCalls = resolveToolCalls(conversation.request, result, toolCallsDone);

                if (isNotEmptyArray(toolCalls)) {
                    Queue.offerUnsafe(queue, { type: FinanceChatEventEnum.TEXT_SNAPSHOT, text: FINANCE_CHAT_TEXT_RESET });

                    const toolMessages = yield* runFinanceToolCalls(toolCalls, queue, executeTool);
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

                const answer = stripFinanceChatThinking(result.content).trim();

                if (!isNotEmptyString(answer) || isRawFinanceToolCallOutput(answer)) {
                    return yield* FinanceToolArgumentsError.make();
                }

                Queue.offerUnsafe(queue, { type: FinanceChatEventEnum.ANSWER_DONE, text: answer });
            });

        return {
            profile: Effect.succeed(QWEN_1_7B_FINANCE_CHAT_PROFILE),

            respond: (request: FinanceChatRequestInterface, executeTool: LlamaConversationInterface['executeTool']) =>
                Stream.callback<FinanceChatModelEvent, FinanceChatModelError, Db>(queue =>
                    converse({ request, executeTool, queue }, buildInitialMessages(request), 0).pipe(
                        Effect.catchTags({
                            AiNotReadyError: () => ChatModelUnavailableError.make({ reason: AiModelUnavailableReasonEnum.MODEL_NOT_READY })
                        }),
                        Effect.andThen(Queue.end(queue))
                    )
                ),

            countTokens: (text: string) =>
                chatService
                    .useContext(context => Effect.promise(() => context.tokenize(text)))
                    .pipe(
                        Effect.map(({ tokens }) => tokens.length),
                        Effect.catchTags({ AiNotReadyError: () => Effect.succeed(estimateFinanceChatTokens(text)) })
                    )
        };
    })
}) {
    static readonly layer = Layer.effect(LlamaFinanceChatAdapter, LlamaFinanceChatAdapter.make).pipe(Layer.provide([ChatService.layer]));
}
