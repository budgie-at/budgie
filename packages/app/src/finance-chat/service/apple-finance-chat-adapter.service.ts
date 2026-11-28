import {
    APPLE_FOUNDATION_FINANCE_CHAT_PROFILE,
    ChatContextExceededError,
    ChatGuardrailError,
    ChatGuardrailReasonEnum,
    ChatModelUnavailableError,
    ChatModelUnavailableReasonEnum,
    FINANCE_CHAT_CHARACTERS_PER_TOKEN,
    FINANCE_CHAT_MAX_TOOL_CALLS,
    FinanceChatEventEnum,
    FinanceChatRoleEnum,
    FinanceToolArgumentsError,
    runFinanceToolCalls,
    UnsupportedLanguageError
} from '@budgie/ai';
import { SettingsRepository } from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Duration from 'effect/Duration';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Layer from 'effect/Layer';
import * as Queue from 'effect/Queue';
import * as Ref from 'effect/Ref';
import * as Schedule from 'effect/Schedule';
import * as Schema from 'effect/Schema';
import * as Semaphore from 'effect/Semaphore';
import * as Stream from 'effect/Stream';
import { AppState } from 'react-native';

import { isDefined, isNotEmptyString, isPositiveNumber } from '@rnw-community/shared';

import { AppleFoundationModelsModule } from '../../../modules/apple-foundation-models';
import { AppleAvailabilityStatusEnum } from '../../../modules/apple-foundation-models/src/apple-availability-status.enum';
import { AppleErrorCodeEnum } from '../../../modules/apple-foundation-models/src/apple-error-code.enum';
import { AppleEventTypeEnum } from '../../../modules/apple-foundation-models/src/apple-event-type.enum';
import { AppleHistoryRoleEnum } from '../../../modules/apple-foundation-models/src/apple-history-role.enum';
import { AppleUnavailableReasonEnum } from '../../../modules/apple-foundation-models/src/apple-unavailable-reason.enum';
import { NativeCallError } from '../../@generic/error/native-call.error';
import { FINANCE_CHAT_TEXT_RESET } from '../../ai/utils/ai-constants.util';
import { AppleRateLimitedError } from '../error/apple-rate-limited.error';

import { AppleFoundationModelsAvailabilityService } from './apple-foundation-models-availability.service';

import type { AppleErrorEventInterface } from '../../../modules/apple-foundation-models/src/apple-error-event.interface';
import type { AppleEventType } from '../../../modules/apple-foundation-models/src/apple-event.type';
import type { AppleFoundationModelsClientInterface } from '../../../modules/apple-foundation-models/src/apple-foundation-models-client.interface';
import type { AppleStartRequestInterface } from '../../../modules/apple-foundation-models/src/apple-start-request.interface';
import type { AppleToolCallEventInterface } from '../../../modules/apple-foundation-models/src/apple-tool-call-event.interface';
import type { AppleRunInterface } from '../interface/apple-run.interface';
import type { FinanceChatModelError, FinanceChatModelEvent, FinanceChatRequestInterface, FinanceToolExecutor } from '@budgie/ai';
import type { Db } from '@budgie/contracts';

export class AppleFinanceChatAdapter extends Context.Service<AppleFinanceChatAdapter>()('@budgie/app/AppleFinanceChatAdapter', {
    make: Effect.gen(function* () {
        const availabilityService = yield* AppleFoundationModelsAvailabilityService;
        const settingsRepository = yield* SettingsRepository;
        const requestPermit = yield* Semaphore.make(1);
        const requestCounter = yield* Ref.make(0);
        const nativeModule = AppleFoundationModelsModule;
        const isRateLimited = Schema.is(AppleRateLimitedError);
        const encodeJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));
        const textReset: FinanceChatModelEvent = { type: FinanceChatEventEnum.TEXT_SNAPSHOT, text: FINANCE_CHAT_TEXT_RESET };

        const toHistoryRole = {
            [FinanceChatRoleEnum.USER]: AppleHistoryRoleEnum.USER,
            [FinanceChatRoleEnum.ASSISTANT]: AppleHistoryRoleEnum.ASSISTANT
        } as const satisfies Record<FinanceChatRoleEnum, AppleHistoryRoleEnum>;

        const toUnavailableReason = {
            [AppleUnavailableReasonEnum.OS_TOO_OLD]: ChatModelUnavailableReasonEnum.OS_TOO_OLD,
            [AppleUnavailableReasonEnum.DEVICE_NOT_ELIGIBLE]: ChatModelUnavailableReasonEnum.DEVICE_NOT_ELIGIBLE,
            [AppleUnavailableReasonEnum.APPLE_INTELLIGENCE_DISABLED]: ChatModelUnavailableReasonEnum.APPLE_INTELLIGENCE_DISABLED,
            [AppleUnavailableReasonEnum.MODEL_NOT_READY]: ChatModelUnavailableReasonEnum.MODEL_NOT_READY,
            [AppleUnavailableReasonEnum.PLATFORM]: ChatModelUnavailableReasonEnum.PLATFORM,
            [AppleUnavailableReasonEnum.UNKNOWN]: ChatModelUnavailableReasonEnum.MODEL_NOT_READY
        } as const satisfies Record<AppleUnavailableReasonEnum, ChatModelUnavailableReasonEnum>;

        const nativeFailures = {
            [AppleErrorCodeEnum.CONTEXT_EXCEEDED]: (_event, contextTokens) => ChatContextExceededError.make({ contextTokens }),
            [AppleErrorCodeEnum.UNSUPPORTED_LOCALE]: () =>
                settingsRepository.getSettings().pipe(
                    Effect.orDie,
                    Effect.flatMap(settings => UnsupportedLanguageError.make({ language: settings.language }))
                ),
            [AppleErrorCodeEnum.GUARDRAIL]: () => ChatGuardrailError.make({ reason: ChatGuardrailReasonEnum.GUARDRAIL }),
            [AppleErrorCodeEnum.REFUSAL]: () => ChatGuardrailError.make({ reason: ChatGuardrailReasonEnum.REFUSAL }),
            [AppleErrorCodeEnum.RATE_LIMITED]: () => AppleRateLimitedError.make({}),
            [AppleErrorCodeEnum.UNSUPPORTED_SCHEMA]: () =>
                ChatModelUnavailableError.make({ reason: ChatModelUnavailableReasonEnum.PLATFORM }),
            [AppleErrorCodeEnum.MODEL_UNAVAILABLE]: () =>
                ChatModelUnavailableError.make({ reason: ChatModelUnavailableReasonEnum.MODEL_NOT_READY }),
            [AppleErrorCodeEnum.CANCELLED]: () =>
                ChatModelUnavailableError.make({ reason: ChatModelUnavailableReasonEnum.MODEL_NOT_READY }),
            [AppleErrorCodeEnum.UNKNOWN]: event => Effect.die(event.detail)
        } as const satisfies Record<
            AppleErrorCodeEnum,
            (
                event: AppleErrorEventInterface,
                contextTokens: number
            ) => Effect.Effect<never, FinanceChatModelError | AppleRateLimitedError, Db>
        >;

        const estimateTokens = (text: string): number => Math.ceil(text.length / FINANCE_CHAT_CHARACTERS_PER_TOKEN);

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

            const toolMessages = yield* runFinanceToolCalls(
                [{ id: event.callId, function: { name: event.name, arguments: event.argumentsJson } }],
                run.output,
                run.executeTool
            );

            yield* Effect.forEach(toolMessages, message =>
                Effect.promise(() => run.nativeModule.resolveToolCall(message.tool_call_id, message.content))
            );
        });

        const pump = (run: AppleRunInterface): Effect.Effect<void, FinanceChatModelError | AppleRateLimitedError, Db> =>
            Effect.gen(function* () {
                const event = yield* Queue.take(run.nativeEvents);

                if (event.type === AppleEventTypeEnum.ERROR) {
                    return yield* nativeFailures[event.code](event, run.contextTokens);
                }

                if (event.type === AppleEventTypeEnum.DONE) {
                    if (!isNotEmptyString(event.text.trim())) {
                        return yield* FinanceToolArgumentsError.make({ tool: null });
                    }

                    return yield* Queue.offer(run.output, { type: FinanceChatEventEnum.ANSWER_DONE, text: event.text });
                }

                if (event.type === AppleEventTypeEnum.TOOL_CALL) {
                    yield* runToolCall(run, event);
                } else {
                    const text = yield* Ref.updateAndGet(run.text, current =>
                        event.type === AppleEventTypeEnum.DELTA ? `${current}${event.text}` : event.text
                    );

                    yield* Queue.offer(run.output, { type: FinanceChatEventEnum.TEXT_SNAPSHOT, text });
                }

                return yield* pump(run);
            });

        const startNative = (
            client: AppleFoundationModelsClientInterface,
            startRequest: AppleStartRequestInterface,
            nativeEvents: Queue.Queue<AppleEventType>
        ) =>
            Effect.acquireRelease(
                Effect.sync(() =>
                    client.addListener('onEvent', event => {
                        if (event.requestId === startRequest.requestId) {
                            Queue.offerUnsafe(nativeEvents, event);
                        }
                    })
                ),
                subscription =>
                    Effect.sync(() => {
                        subscription.remove();
                    })
            ).pipe(
                Effect.andThen(
                    Effect.addFinalizer(exit =>
                        Exit.isSuccess(exit)
                            ? Effect.void
                            : Effect.tryPromise({
                                  try: () => client.cancel(startRequest.requestId),
                                  catch: cause => NativeCallError.make({ cause })
                              }).pipe(Effect.ignore)
                    )
                ),
                Effect.andThen(Effect.promise(() => client.start(startRequest)))
            );

        const runAttempt = (
            request: FinanceChatRequestInterface,
            executeTool: FinanceToolExecutor,
            output: AppleRunInterface['output']
        ): Effect.Effect<void, FinanceChatModelError | AppleRateLimitedError, Db> =>
            Effect.scoped(
                Effect.gen(function* () {
                    const availability = yield* availabilityService.read;

                    if (availability.status === AppleAvailabilityStatusEnum.UNAVAILABLE) {
                        return yield* ChatModelUnavailableError.make({ reason: toUnavailableReason[availability.reason] });
                    }

                    if (!isDefined(nativeModule)) {
                        return yield* ChatModelUnavailableError.make({ reason: ChatModelUnavailableReasonEnum.PLATFORM });
                    }

                    const requestNumber = yield* Ref.updateAndGet(requestCounter, count => count + 1);
                    const nativeEvents = yield* Queue.unbounded<AppleEventType>();
                    const startRequest = yield* buildStartRequest(`apple-${requestNumber}`, request);

                    yield* startNative(nativeModule, startRequest, nativeEvents);

                    return yield* pump({
                        nativeModule,
                        output,
                        nativeEvents,
                        executeTool,
                        text: yield* Ref.make(FINANCE_CHAT_TEXT_RESET),
                        contextTokens: request.profile.contextTokens
                    });
                })
            );

        return {
            profile: availabilityService.read.pipe(
                Effect.map(availability =>
                    availability.status === AppleAvailabilityStatusEnum.AVAILABLE && isPositiveNumber(availability.contextSize)
                        ? { ...APPLE_FOUNDATION_FINANCE_CHAT_PROFILE, contextTokens: availability.contextSize }
                        : APPLE_FOUNDATION_FINANCE_CHAT_PROFILE
                )
            ),

            respond: (request: FinanceChatRequestInterface, executeTool: FinanceToolExecutor) =>
                Stream.callback<FinanceChatModelEvent, FinanceChatModelError, Db>(output =>
                    requestPermit
                        .withPermit(
                            runAttempt(request, executeTool, output).pipe(
                                Effect.tapError(error => (isRateLimited(error) ? Queue.offer(output, textReset) : Effect.void)),
                                Effect.retry({
                                    times: 2,
                                    schedule: Schedule.spaced(Duration.seconds(1)),
                                    while: error => isRateLimited(error)
                                }),
                                Effect.catchTags({
                                    AppleRateLimitedError: () =>
                                        ChatModelUnavailableError.make({ reason: ChatModelUnavailableReasonEnum.MODEL_NOT_READY })
                                })
                            )
                        )
                        .pipe(Effect.andThen(Queue.end(output)))
                ),

            countTokens: (text: string) =>
                (isDefined(nativeModule)
                    ? Effect.tryPromise({ try: () => nativeModule.tokenCount(text), catch: cause => NativeCallError.make({ cause }) })
                    : Effect.succeed(null)
                ).pipe(
                    Effect.map(count => (isPositiveNumber(count) ? count : estimateTokens(text))),
                    Effect.orElseSucceed(() => estimateTokens(text))
                )
        };
    })
}) {
    static readonly layer = Layer.effect(AppleFinanceChatAdapter, AppleFinanceChatAdapter.make).pipe(
        Layer.provide([AppleFoundationModelsAvailabilityService.layer, SettingsRepository.layer])
    );
}
