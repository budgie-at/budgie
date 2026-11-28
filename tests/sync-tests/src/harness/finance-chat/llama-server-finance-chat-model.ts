import {
    FINANCE_CHAT_CHARACTERS_PER_TOKEN,
    FinanceChatEventEnum,
    FinanceChatModel,
    FinanceChatRoleEnum,
    QWEN_1_7B_FINANCE_CHAT_PROFILE
} from '@budgie/ai';
import * as Effect from 'effect/Effect';
import * as FetchHttpClient from 'effect/http/FetchHttpClient';
import * as HttpClient from 'effect/http/HttpClient';
import * as HttpClientRequest from 'effect/http/HttpClientRequest';
import * as HttpIncomingMessage from 'effect/http/HttpIncomingMessage';
import * as Layer from 'effect/Layer';
import * as Queue from 'effect/Queue';
import * as Schema from 'effect/Schema';
import * as Stream from 'effect/Stream';

import type { FinanceChatModelError, FinanceChatModelEvent, FinanceChatRequestInterface, FinanceToolExecutor } from '@budgie/ai';
import type { Db } from '@budgie/contracts';
import type * as Cause from 'effect/Cause';

interface EvalToolCallInterface {
    readonly id: string;
    readonly type: 'function';
    readonly function: { readonly name: string; readonly arguments: string };
}

interface EvalMessageInterface {
    readonly role: string;
    readonly content: string;
    readonly tool_calls?: readonly EvalToolCallInterface[];
    readonly tool_call_id?: string;
}

const EvalToolCallSchema = Schema.Struct({
    id: Schema.optionalKey(Schema.String),
    function: Schema.Struct({ name: Schema.String, arguments: Schema.String })
});

const CompletionSchema = Schema.Struct({
    choices: Schema.Array(
        Schema.Struct({
            message: Schema.Struct({
                content: Schema.NullOr(Schema.String),
                tool_calls: EvalToolCallSchema.pipe(Schema.Array, Schema.optionalKey)
            })
        })
    )
});

const MAX_ROUNDS = 5;

const realFetch = globalThis.fetch;

export const makeLlamaServerFinanceChatModel = (baseUrl: string) =>
    Layer.effect(
        FinanceChatModel,
        Effect.gen(function* () {
            const httpClient = yield* HttpClient.HttpClient;

            const complete = (request: FinanceChatRequestInterface, messages: readonly EvalMessageInterface[], round: number) =>
                HttpClientRequest.post(`${baseUrl}/v1/chat/completions`).pipe(
                    HttpClientRequest.bodyJson({
                        messages,
                        tools: request.tools.map(tool => ({
                            type: 'function',
                            function: { name: tool.name, description: tool.description, parameters: tool.parameters }
                        })),
                        tool_choice: round < MAX_ROUNDS - 1 ? 'auto' : 'none',
                        parallel_tool_calls: false,
                        temperature: 0.3,
                        top_k: 20,
                        top_p: 0.8,
                        max_tokens: request.profile.answerReserveTokens,
                        chat_template_kwargs: { enable_thinking: false }
                    }),
                    Effect.flatMap(httpRequest => httpClient.execute(httpRequest)),
                    Effect.flatMap(HttpIncomingMessage.schemaBodyJson(CompletionSchema)),
                    Effect.map(({ choices }) => choices[0].message),
                    Effect.orDie
                );

            const converse = (
                request: FinanceChatRequestInterface,
                executeTool: FinanceToolExecutor,
                queue: Queue.Enqueue<FinanceChatModelEvent, FinanceChatModelError | Cause.Done>,
                messages: readonly EvalMessageInterface[]
            ): Effect.Effect<void, FinanceChatModelError, Db> =>
                Effect.gen(function* () {
                    const round = messages.filter(message => message.role === 'tool').length;
                    const message = yield* complete(request, messages, round);
                    const toolCalls = (message.tool_calls ?? []).map((call, index): EvalToolCallInterface => ({
                        id: call.id ?? `call_${round + index}`,
                        type: 'function',
                        function: call.function
                    }));

                    if (toolCalls.length > 0 && round < MAX_ROUNDS - 1) {
                        const toolMessages = yield* Effect.forEach(toolCalls, call =>
                            Effect.sync(() =>
                                Queue.offerUnsafe(queue, { type: FinanceChatEventEnum.TOOL_STARTED, tool: call.function.name })
                            ).pipe(
                                Effect.andThen(executeTool(call.function.name, call.function.arguments)),
                                Effect.map((output): EvalMessageInterface => ({ role: 'tool', content: output, tool_call_id: call.id }))
                            )
                        );

                        return yield* converse(request, executeTool, queue, [
                            ...messages,
                            { role: 'assistant', content: '', tool_calls: toolCalls },
                            ...toolMessages
                        ]);
                    }

                    Queue.offerUnsafe(queue, { type: FinanceChatEventEnum.ANSWER_DONE, text: message.content?.trim() ?? '' });
                });

            return {
                profile: Effect.succeed(QWEN_1_7B_FINANCE_CHAT_PROFILE),
                countTokens: text => Effect.succeed(Math.ceil(text.length / FINANCE_CHAT_CHARACTERS_PER_TOKEN)),
                respond: (request, executeTool) =>
                    Stream.callback<FinanceChatModelEvent, FinanceChatModelError, Db>(queue =>
                        converse(request, executeTool, queue, [
                            { role: 'system', content: request.instructions },
                            ...request.history.map((turn): EvalMessageInterface => ({
                                role: turn.role === FinanceChatRoleEnum.USER ? 'user' : 'assistant',
                                content: turn.content
                            })),
                            { role: 'user', content: request.question }
                        ]).pipe(Effect.andThen(Queue.end(queue)))
                    )
            };
        })
    ).pipe(Layer.provide(FetchHttpClient.layer.pipe(Layer.provide(Layer.succeed(FetchHttpClient.Fetch)(realFetch)))));
