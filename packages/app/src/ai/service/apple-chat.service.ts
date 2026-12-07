import { AiInvokeError } from '@budgie/ai';
import { SettingsRepository } from '@budgie/contracts';
import * as Cause from 'effect/Cause';
import * as Context from 'effect/Context';
import * as Duration from 'effect/Duration';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Queue from 'effect/Queue';
import * as Random from 'effect/Random';
import * as Ref from 'effect/Ref';
import * as Schema from 'effect/Schema';

import { isDefined } from '@rnw-community/shared';

import { AppleFoundationModelsModule } from '../../../modules/apple-foundation-models';
import { AppleErrorCodeEnum } from '../../../modules/apple-foundation-models/src/apple-error-code.enum';
import { AppleEventTypeEnum } from '../../../modules/apple-foundation-models/src/apple-event-type.enum';
import { NativeCallError } from '../../@generic/error/native-call.error';
import { AiContentRejectedError } from '../error/ai-content-rejected.error';
import { AppleIntelligenceUnavailableError } from '../error/apple-intelligence-unavailable.error';
import { AppleRateLimitedError } from '../error/apple-rate-limited.error';
import { DEFAULT_MAX_TOKENS } from '../utils/ai-constants.util';
import { retryAppleRateLimit } from '../utils/retry-apple-rate-limit.util';
import { startAppleRequest } from '../utils/start-apple-request.util';

import { AppleFoundationModelsAvailabilityService } from './apple-foundation-models-availability.service';

import type { AppleEventType } from '../../../modules/apple-foundation-models/src/apple-event.type';
import type { AppleStartRequestInterface } from '../../../modules/apple-foundation-models/src/apple-start-request.interface';
import type { ChatInvokerInterface, GenerateOptionsInterface } from '@budgie/ai';

export class AppleChatService extends Context.Service<AppleChatService>()('@budgie/app/AppleChatService', {
    make: Effect.gen(function* () {
        const availabilityService = yield* AppleFoundationModelsAvailabilityService;
        const settingsRepository = yield* SettingsRepository;
        const nativeModule = AppleFoundationModelsModule;
        const isRateLimited = Schema.is(AppleRateLimitedError);
        const encodeJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));
        const decodeWrappedItems = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Struct({ items: Schema.Unknown })));
        const minimumGuidedResponseTokens = 256;
        const requestTimeout = Duration.seconds(60);
        const rejectionCodes = new Set<AppleErrorCodeEnum>([
            AppleErrorCodeEnum.UNSUPPORTED_LOCALE,
            AppleErrorCodeEnum.GUARDRAIL,
            AppleErrorCodeEnum.REFUSAL
        ]);
        const inFlightRequestId = yield* Ref.make<string | null>(null);
        const notReadyFailure = Effect.fail(AiInvokeError.make({ cause: AppleIntelligenceUnavailableError.make({}) }));

        const isReady: ChatInvokerInterface['isReady'] = settingsRepository.getSettings().pipe(
            Effect.orDie,
            Effect.flatMap(settings => availabilityService.isReadyFor(settings.language))
        );

        const isArraySchema = (schema: object): boolean => 'type' in schema && schema.type === 'array';

        const toResponseJsonSchema = (schema: object) =>
            encodeJson(isArraySchema(schema) ? { type: 'object', properties: { items: schema }, required: ['items'] } : schema).pipe(
                Effect.mapError(cause => AiInvokeError.make({ cause }))
            );

        const unwrapItems = (text: string) =>
            decodeWrappedItems(text).pipe(
                Effect.flatMap(wrapped => encodeJson(wrapped.items)),
                Effect.mapError(cause => AiInvokeError.make({ cause }))
            );

        const awaitText = (
            nativeEvents: Queue.Queue<AppleEventType>,
            throwOnInterrupt: boolean
        ): Effect.Effect<string, AiInvokeError | AppleRateLimitedError> =>
            Effect.flatMap(Queue.take(nativeEvents), event => {
                if (event.type === AppleEventTypeEnum.DONE) {
                    return Effect.succeed(event.text);
                }

                if (event.type !== AppleEventTypeEnum.ERROR) {
                    return awaitText(nativeEvents, throwOnInterrupt);
                }

                if (event.code === AppleErrorCodeEnum.RATE_LIMITED) {
                    return Effect.fail(AppleRateLimitedError.make({}));
                }

                if (event.code === AppleErrorCodeEnum.CANCELLED && throwOnInterrupt) {
                    return Effect.interrupt;
                }

                if (rejectionCodes.has(event.code)) {
                    return Effect.fail(
                        AiInvokeError.make({
                            cause: AiContentRejectedError.make({
                                isUnsupportedLocale: event.code === AppleErrorCodeEnum.UNSUPPORTED_LOCALE
                            })
                        })
                    );
                }

                return Effect.fail(AiInvokeError.make({ cause: new Error(event.code) }));
            });

        const attempt = (systemPrompt: string, userMessage: string, options: GenerateOptionsInterface | undefined) =>
            availabilityService.requestPermit.withPermit(
                Effect.scoped(
                    Effect.gen(function* () {
                        if (!isDefined(nativeModule)) {
                            return yield* notReadyFailure;
                        }

                        const requestId = `apple-chat-${yield* Random.nextInt}`;
                        const responseJsonSchema = isDefined(options?.responseFormat)
                            ? yield* toResponseJsonSchema(options.responseFormat.jsonSchema.schema)
                            : null;
                        const nativeEvents = yield* Queue.unbounded<AppleEventType>();

                        yield* Effect.acquireRelease(Ref.set(inFlightRequestId, requestId), () => Ref.set(inFlightRequestId, null));

                        yield* startAppleRequest(
                            nativeModule,
                            {
                                requestId,
                                instructions: systemPrompt,
                                history: [],
                                prompt: userMessage,
                                tools: [],
                                maxToolRounds: 0,
                                maximumResponseTokens: isDefined(responseJsonSchema)
                                    ? Math.max(options?.maxNewTokens ?? DEFAULT_MAX_TOKENS, minimumGuidedResponseTokens)
                                    : (options?.maxNewTokens ?? DEFAULT_MAX_TOKENS),
                                stream: false,
                                ...(isDefined(responseJsonSchema) && { responseJsonSchema }),
                                ...(isDefined(options?.temperature) && { temperature: options.temperature })
                            } satisfies AppleStartRequestInterface,
                            nativeEvents
                        );

                        const text = yield* awaitText(nativeEvents, options?.throwOnInterrupt === true).pipe(
                            Effect.timeout(requestTimeout),
                            Effect.mapError(error => (Cause.isTimeoutError(error) ? AiInvokeError.make({ cause: error }) : error))
                        );

                        return isDefined(options?.responseFormat) && isArraySchema(options.responseFormat.jsonSchema.schema)
                            ? yield* unwrapItems(text)
                            : text;
                    })
                )
            );

        return {
            isReady,
            interrupt: Effect.flatMap(Ref.get(inFlightRequestId), requestId =>
                isDefined(requestId) && isDefined(nativeModule)
                    ? Effect.tryPromise({
                          try: () => nativeModule.cancel(requestId),
                          catch: cause => NativeCallError.make({ cause })
                      }).pipe(Effect.ignore)
                    : Effect.void
            ),
            generate: Effect.fn('AppleChatService.generate')(function* (
                systemPrompt: string,
                userMessage: string,
                options?: GenerateOptionsInterface
            ) {
                if (!(yield* isReady)) {
                    return yield* notReadyFailure;
                }

                return yield* attempt(systemPrompt, userMessage, options).pipe(
                    retryAppleRateLimit,
                    Effect.mapError(error => (isRateLimited(error) ? AiInvokeError.make({ cause: error }) : error))
                );
            })
        };
    })
}) {
    static readonly layer = Layer.effect(AppleChatService, AppleChatService.make).pipe(
        Layer.provide([AppleFoundationModelsAvailabilityService.layer, SettingsRepository.layer])
    );
}
