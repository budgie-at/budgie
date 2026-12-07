import { AiModelUnavailableReasonEnum } from '@budgie/contracts';
import {
    APPLE_FOUNDATION_FINANCE_CHAT_PROFILE,
    ChatContextExceededError,
    ChatGuardrailError,
    ChatModelUnavailableError,
    estimateFinanceChatTokens,
    FINANCE_CHAT_MAX_TOOL_CALLS,
    FinanceChatEventEnum,
    FinanceChatRoleEnum,
    FinanceToolArgumentsError,
    UnsupportedLanguageError
} from '@budgie/finance-chat';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Queue from 'effect/Queue';
import * as Ref from 'effect/Ref';
import * as Schema from 'effect/Schema';
import * as Stream from 'effect/Stream';
import { AppState } from 'react-native';

import { isDefined, isNotEmptyString, isPositiveNumber } from '@rnw-community/shared';

import { AppleFoundationModelsModule } from '../../../modules/apple-foundation-models';
import { AppleAvailabilityStatusEnum } from '../../../modules/apple-foundation-models/src/apple-availability-status.enum';
import { AppleErrorCodeEnum } from '../../../modules/apple-foundation-models/src/apple-error-code.enum';
import { AppleEventTypeEnum } from '../../../modules/apple-foundation-models/src/apple-event-type.enum';
import { AppleHistoryRoleEnum } from '../../../modules/apple-foundation-models/src/apple-history-role.enum';
import { NativeCallError } from '../../@generic/error/native-call.error';
import { APPLE_UNAVAILABLE_REASON_MAP } from '../../ai/constant/apple-unavailable-reason-map.constant';
import { AppleRateLimitedError } from '../../ai/error/apple-rate-limited.error';
import { AppleFoundationModelsAvailabilityService } from '../../ai/service/apple-foundation-models-availability.service';
import { FINANCE_CHAT_TEXT_RESET } from '../../ai/utils/ai-constants.util';
import { retryAppleRateLimit } from '../../ai/utils/retry-apple-rate-limit.util';
import { startAppleRequest } from '../../ai/utils/start-apple-request.util';

import type { AppleErrorEventInterface } from '../../../modules/apple-foundation-models/src/apple-error-event.interface';
import type { AppleEventType } from '../../../modules/apple-foundation-models/src/apple-event.type';
import type { AppleStartRequestInterface } from '../../../modules/apple-foundation-models/src/apple-start-request.interface';
import type { AppleToolCallEventInterface } from '../../../modules/apple-foundation-models/src/apple-tool-call-event.interface';
import type { AppleRunInterface } from '../interface/apple-run.interface';
import type { Db } from '@budgie/contracts';
import type { FinanceChatModelError, FinanceChatModelEvent, FinanceChatRequestInterface, FinanceToolExecutor } from '@budgie/finance-chat';

export class AppleFinanceChatAdapter extends Context.Service<AppleFinanceChatAdapter>()('@budgie/app/AppleFinanceChatAdapter', {
    make: Effect.gen(function* () {
        const availabilityService = yield* AppleFoundationModelsAvailabilityService;
        const requestCounter = yield* Ref.make(0);
        const nativeModule = AppleFoundationModelsModule;
        const isRateLimited = Schema.is(AppleRateLimitedError);
        const encodeJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));
        const textReset: FinanceChatModelEvent = { type: FinanceChatEventEnum.TEXT_SNAPSHOT, text: FINANCE_CHAT_TEXT_RESET };

        const toHistoryRole = {
            [FinanceChatRoleEnum.USER]: AppleHistoryRoleEnum.USER,
            [FinanceChatRoleEnum.ASSISTANT]: AppleHistoryRoleEnum.ASSISTANT
        } as const satisfies Record<FinanceChatRoleEnum, AppleHistoryRoleEnum>;

        const nativeFailures = {
            [AppleErrorCodeEnum.CONTEXT_EXCEEDED]: () => ChatContextExceededError.make(),
            [AppleErrorCodeEnum.UNSUPPORTED_LOCALE]: () => UnsupportedLanguageError.make(),
            [AppleErrorCodeEnum.GUARDRAIL]: () => ChatGuardrailError.make(),
            [AppleErrorCodeEnum.REFUSAL]: () => ChatGuardrailError.make(),
            [AppleErrorCodeEnum.RATE_LIMITED]: () => AppleRateLimitedError.make({}),
            [AppleErrorCodeEnum.UNSUPPORTED_SCHEMA]: () =>
                ChatModelUnavailableError.make({ reason: AiModelUnavailableReasonEnum.PLATFORM }),
            [AppleErrorCodeEnum.MODEL_UNAVAILABLE]: () =>
                ChatModelUnavailableError.make({ reason: AiModelUnavailableReasonEnum.MODEL_NOT_READY }),
            [AppleErrorCodeEnum.CANCELLED]: () => ChatModelUnavailableError.make({ reason: AiModelUnavailableReasonEnum.MODEL_NOT_READY }),
            [AppleErrorCodeEnum.UNKNOWN]: event => Effect.die(event.detail)
        } as const satisfies Record<
            AppleErrorCodeEnum,
            (event: AppleErrorEventInterface) => Effect.Effect<never, FinanceChatModelError | AppleRateLimitedError, Db>
        >;

        const buildStartRequest = Effect.fnUntraced(function* (requestId: string, request: FinanceChatRequestInterface) {
            const tools = yield* Effect.forEach(request.tools, tool =>
                encodeJson(tool.parameters).pipe(
                    Effect.map(parametersJsonSchema => ({ name: tool.name, description: tool.description, parametersJsonSchema }))
                )
            ).pipe(Effect.orDie);
            const isForeground = yield* Effect.sync(() => AppState.currentState === 'active');

            return {
                requestId,
                instructions: request.instructions,
                history: request.history.map(message => ({ role: toHistoryRole[message.role], content: message.content })),
                prompt: request.question,
                tools,
                maxToolRounds: FINANCE_CHAT_MAX_TOOL_CALLS,
                maximumResponseTokens: request.profile.answerReserveTokens,
                stream: isForeground
            } satisfies AppleStartRequestInterface;
        });

        const runToolCall = Effect.fnUntraced(function* (run: AppleRunInterface, event: AppleToolCallEventInterface) {
            yield* Ref.set(run.text, FINANCE_CHAT_TEXT_RESET);
            yield* Queue.offer(run.output, textReset);

            yield* Queue.offer(run.output, { type: FinanceChatEventEnum.TOOL_STARTED, tool: event.name });

            const output = yield* run.executeTool(event.name, event.argumentsJson);

            yield* Effect.promise(() => run.nativeModule.resolveToolCall(event.callId, output));
        });

        const handleNextEvent = Effect.fnUntraced(function* (run: AppleRunInterface) {
            const event = yield* Queue.take(run.nativeEvents);

            if (event.type === AppleEventTypeEnum.ERROR) {
                return yield* nativeFailures[event.code](event);
            }

            if (event.type === AppleEventTypeEnum.DONE) {
                if (!isNotEmptyString(event.text.trim())) {
                    return yield* FinanceToolArgumentsError.make();
                }

                yield* Queue.offer(run.output, { type: FinanceChatEventEnum.ANSWER_DONE, text: event.text });

                return true;
            }

            if (event.type === AppleEventTypeEnum.TOOL_CALL) {
                yield* runToolCall(run, event);
            } else {
                const text = yield* Ref.updateAndGet(run.text, current =>
                    event.type === AppleEventTypeEnum.DELTA ? `${current}${event.text}` : event.text
                );

                yield* Queue.offer(run.output, { type: FinanceChatEventEnum.TEXT_SNAPSHOT, text });
            }

            return false;
        });

        const pump = (run: AppleRunInterface) => handleNextEvent(run).pipe(Effect.repeat({ until: isDone => isDone }));

        const runAttempt = (
            request: FinanceChatRequestInterface,
            executeTool: FinanceToolExecutor,
            output: AppleRunInterface['output']
        ): Effect.Effect<void, FinanceChatModelError | AppleRateLimitedError, Db> =>
            Effect.scoped(
                Effect.gen(function* () {
                    const availability = yield* availabilityService.read;

                    if (availability.status === AppleAvailabilityStatusEnum.UNAVAILABLE) {
                        return yield* ChatModelUnavailableError.make({ reason: APPLE_UNAVAILABLE_REASON_MAP[availability.reason] });
                    }

                    if (!isDefined(nativeModule)) {
                        return yield* ChatModelUnavailableError.make({ reason: AiModelUnavailableReasonEnum.PLATFORM });
                    }

                    const requestNumber = yield* Ref.updateAndGet(requestCounter, count => count + 1);
                    const nativeEvents = yield* Queue.unbounded<AppleEventType>();
                    const startRequest = yield* buildStartRequest(`apple-${requestNumber}`, request);

                    yield* startAppleRequest(nativeModule, startRequest, nativeEvents);

                    yield* pump({
                        nativeModule,
                        output,
                        nativeEvents,
                        executeTool,
                        text: yield* Ref.make(FINANCE_CHAT_TEXT_RESET)
                    });
                })
            );

        return {
            profile: Effect.succeed(APPLE_FOUNDATION_FINANCE_CHAT_PROFILE),

            respond: (request: FinanceChatRequestInterface, executeTool: FinanceToolExecutor) =>
                Stream.callback<FinanceChatModelEvent, FinanceChatModelError, Db>(output => {
                    const attemptState = { toolCalls: 0 };
                    const countedExecuteTool: FinanceToolExecutor = (name, argumentsJson) =>
                        Effect.suspend(() => {
                            attemptState.toolCalls += 1;

                            return executeTool(name, argumentsJson);
                        });

                    return availabilityService.requestPermit
                        .withPermit(
                            runAttempt(request, countedExecuteTool, output).pipe(
                                Effect.catchTags({
                                    AppleRateLimitedError: error =>
                                        attemptState.toolCalls > 0
                                            ? ChatModelUnavailableError.make({ reason: AiModelUnavailableReasonEnum.MODEL_NOT_READY })
                                            : Effect.fail(error)
                                }),
                                Effect.tapError(error => (isRateLimited(error) ? Queue.offer(output, textReset) : Effect.void)),
                                retryAppleRateLimit,
                                Effect.catchTags({
                                    AppleRateLimitedError: () =>
                                        ChatModelUnavailableError.make({ reason: AiModelUnavailableReasonEnum.MODEL_NOT_READY })
                                })
                            )
                        )
                        .pipe(Effect.andThen(Queue.end(output)));
                }),

            countTokens: (text: string) =>
                (isDefined(nativeModule)
                    ? Effect.tryPromise({ try: () => nativeModule.tokenCount(text), catch: cause => NativeCallError.make({ cause }) })
                    : Effect.succeed(null)
                ).pipe(
                    Effect.map(count => (isPositiveNumber(count) ? count : estimateFinanceChatTokens(text))),
                    Effect.orElseSucceed(() => estimateFinanceChatTokens(text))
                )
        };
    })
}) {
    static readonly layer = Layer.effect(AppleFinanceChatAdapter, AppleFinanceChatAdapter.make).pipe(
        Layer.provide(AppleFoundationModelsAvailabilityService.layer)
    );
}
