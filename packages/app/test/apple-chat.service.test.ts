import { AiInvokeError } from '@budgie/ai';
import { DEFAULT_SETTINGS, SettingsRepository } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Fiber from 'effect/Fiber';
import * as Layer from 'effect/Layer';
import { vi } from 'vitest';

import { AppleAvailabilityStatusEnum } from '../modules/apple-foundation-models/src/apple-availability-status.enum';
import { AppleErrorCodeEnum } from '../modules/apple-foundation-models/src/apple-error-code.enum';
import { AppleEventTypeEnum } from '../modules/apple-foundation-models/src/apple-event-type.enum';
import { AppleUnavailableReasonEnum } from '../modules/apple-foundation-models/src/apple-unavailable-reason.enum';
import { AiContentRejectedError } from '../src/ai/error/ai-content-rejected.error';
import { AppleChatService } from '../src/ai/service/apple-chat.service';
import { AppleFoundationModelsAvailabilityService } from '../src/ai/service/apple-foundation-models-availability.service';

import { fakeApple } from './fixture/fake-apple-foundation-models-module';
import { inertDbLayer } from './fixture/inert-db-layer';
import { runWithClock } from './fixture/run-with-clock';

import type { GenerateOptionsInterface } from '@budgie/ai';

vi.mock('react-native', () => ({ AppState: { currentState: 'active', addEventListener: () => ({ remove: () => undefined }) } }));
vi.mock('expo-constants', () => ({ default: { expoConfig: { extra: { aiEnabled: true } } } }));
vi.mock('../modules/apple-foundation-models', () => import('./fixture/apple-foundation-models-module'));

const serviceLayer = Layer.effect(AppleChatService, AppleChatService.make).pipe(
    Layer.provide([
        AppleFoundationModelsAvailabilityService.layer,
        Layer.mock(SettingsRepository)({ getSettings: () => Effect.succeed(DEFAULT_SETTINGS) })
    ])
);

const withService = <A, E>(use: (service: AppleChatService['Service']) => Effect.Effect<A, E>) =>
    Effect.flatMap(AppleChatService, use).pipe(Effect.provide(Layer.merge(serviceLayer, inertDbLayer)));

const generate = (options?: GenerateOptionsInterface) =>
    Effect.flatMap(AppleChatService, service => service.generate('system prompt', 'user message', options)).pipe(
        Effect.provide(Layer.merge(serviceLayer, inertDbLayer))
    );

const configureDone = (text: string) => {
    fakeApple.configure({
        script: api => {
            api.emit({ type: AppleEventTypeEnum.DONE, text });

            return Promise.resolve();
        }
    });
};

const configureError = (code: AppleErrorCodeEnum) => {
    fakeApple.configure({
        script: api => {
            api.emit({ type: AppleEventTypeEnum.ERROR, code, detail: code });

            return Promise.resolve();
        }
    });
};

const settleUntil = (predicate: () => boolean) => Effect.yieldNow.pipe(Effect.repeat({ until: predicate }));

describe('AppleChatService', () => {
    it.effect('is ready only when Apple is available and the settings language is supported', () =>
        Effect.gen(function* () {
            fakeApple.configure();
            expect(yield* withService(service => service.isReady.pipe(Effect.provide(inertDbLayer)))).toBe(true);

            fakeApple.configure({ supportedLocales: [] });
            expect(yield* withService(service => service.isReady.pipe(Effect.provide(inertDbLayer)))).toBe(false);

            fakeApple.configure({
                availability: { status: AppleAvailabilityStatusEnum.UNAVAILABLE, reason: AppleUnavailableReasonEnum.MODEL_NOT_READY }
            });
            expect(yield* withService(service => service.isReady.pipe(Effect.provide(inertDbLayer)))).toBe(false);
        })
    );

    it.effect('maps the prompts, token cap and temperature into a non-streaming tool-free request and returns the text', () =>
        Effect.gen(function* () {
            configureDone('translated');

            const text = yield* generate({ maxNewTokens: 120, temperature: 0 });

            expect(text).toBe('translated');
            expect(fakeApple.calls.starts).toHaveLength(1);
            expect(fakeApple.calls.starts[0]).toMatchObject({
                instructions: 'system prompt',
                prompt: 'user message',
                history: [],
                tools: [],
                maximumResponseTokens: 120,
                stream: false,
                temperature: 0
            });
            expect(fakeApple.calls.starts[0]?.responseJsonSchema).toBeUndefined();
            expect(fakeApple.listenerCount()).toBe(0);
        })
    );

    it.effect('passes an object response schema through as JSON text with a guided token floor', () =>
        Effect.gen(function* () {
            configureDone('{"value":1}');
            const schema = { type: 'object', properties: { value: { type: 'number' } }, required: ['value'] };

            const text = yield* generate({
                maxNewTokens: 96,
                responseFormat: { type: 'json_schema', jsonSchema: { schema, strict: true } }
            });

            expect(text).toBe('{"value":1}');
            expect(fakeApple.calls.starts[0]?.maximumResponseTokens).toBe(256);
            expect(fakeApple.calls.starts[0]?.responseJsonSchema).toBe(
                '{"type":"object","properties":{"value":{"type":"number"}},"required":["value"]}'
            );
        })
    );

    it.effect('wraps an array response schema in an object and unwraps the generated items', () =>
        Effect.gen(function* () {
            configureDone('{"items":[{"description":"coffee","amount":50}]}');
            const schema = { type: 'array', items: { type: 'object', properties: { amount: { type: 'number' } } } };

            const text = yield* generate({ responseFormat: { type: 'json_schema', jsonSchema: { schema } } });

            expect(text).toBe('[{"description":"coffee","amount":50}]');
            expect(fakeApple.calls.starts[0]?.responseJsonSchema).toBe(
                '{"type":"object","properties":{"items":{"type":"array","items":{"type":"object","properties":{"amount":{"type":"number"}}}}},"required":["items"]}'
            );
        })
    );

    it.effect('fails with AiInvokeError and no native request when Apple is not ready', () =>
        Effect.gen(function* () {
            fakeApple.configure({ supportedLocales: [] });

            const error = yield* Effect.flip(generate());

            expect(error.cause).toMatchObject({ _tag: 'AppleIntelligenceUnavailableError' });
            expect(fakeApple.calls.starts).toHaveLength(0);
        })
    );

    it.effect('turns a native error event into AiInvokeError', () =>
        Effect.gen(function* () {
            configureError(AppleErrorCodeEnum.GUARDRAIL);

            const error = yield* Effect.flip(generate());

            expect(error).toBeInstanceOf(AiInvokeError);
        })
    );

    it.effect.each([AppleErrorCodeEnum.UNSUPPORTED_LOCALE, AppleErrorCodeEnum.GUARDRAIL, AppleErrorCodeEnum.REFUSAL])(
        'wraps the %s rejection as AiContentRejectedError in AiInvokeError',
        code =>
            Effect.gen(function* () {
                configureError(code);

                const error = yield* Effect.flip(generate());

                expect(error).toBeInstanceOf(AiInvokeError);
                expect(error.cause).toBeInstanceOf(AiContentRejectedError);
                expect(error.cause).toMatchObject({ isUnsupportedLocale: code === AppleErrorCodeEnum.UNSUPPORTED_LOCALE });
            })
    );

    it.effect('keeps other native error codes as a plain AiInvokeError cause', () =>
        Effect.gen(function* () {
            configureError(AppleErrorCodeEnum.CONTEXT_EXCEEDED);

            const error = yield* Effect.flip(generate());

            expect(error.cause).not.toBeInstanceOf(AiContentRejectedError);
        })
    );

    it.effect('retries a rate limited request under a fresh request id', () =>
        Effect.gen(function* () {
            let attempts = 0;

            fakeApple.configure({
                script: api => {
                    attempts += 1;
                    api.emit(
                        attempts === 1
                            ? { type: AppleEventTypeEnum.ERROR, code: AppleErrorCodeEnum.RATE_LIMITED, detail: 'rateLimited' }
                            : { type: AppleEventTypeEnum.DONE, text: 'second' }
                    );

                    return Promise.resolve();
                }
            });

            const exit = yield* runWithClock(generate());

            expect(exit).toEqual(Exit.succeed('second'));
            expect(new Set(fakeApple.calls.starts.map(start => start.requestId)).size).toBe(2);
        })
    );

    it.effect('cancels the native request when the fiber is interrupted', () =>
        Effect.gen(function* () {
            fakeApple.configure({ script: () => Promise.withResolvers<void>().promise });

            const fiber = yield* generate().pipe(Effect.forkChild);

            yield* settleUntil(() => fakeApple.calls.starts.length === 1);
            yield* Fiber.interrupt(fiber);

            expect(fakeApple.calls.cancelledRequestIds).toEqual([fakeApple.calls.starts[0]?.requestId]);
            expect(fakeApple.listenerCount()).toBe(0);
        })
    );

    it.effect('fails the in-flight request cleanly when the service is interrupted', () =>
        Effect.gen(function* () {
            const script = { isWaiting: false };

            fakeApple.configure({
                script: async api => {
                    const cancelled = api.waitForCancel();

                    script.isWaiting = true;
                    await cancelled;
                    api.emit({ type: AppleEventTypeEnum.ERROR, code: AppleErrorCodeEnum.CANCELLED, detail: 'cancelled' });
                }
            });

            const exit = yield* withService(service =>
                Effect.gen(function* () {
                    const fiber = yield* service.generate('system prompt', 'user message').pipe(Effect.forkChild);

                    yield* settleUntil(() => script.isWaiting);
                    yield* service.interrupt;

                    return yield* Fiber.await(fiber);
                }).pipe(Effect.provide(inertDbLayer))
            );

            expect(fakeApple.calls.cancelledRequestIds[0]).toBe(fakeApple.calls.starts[0]?.requestId);
            expect(Exit.isFailure(exit) && !Exit.hasInterrupts(exit)).toBe(true);
            expect(fakeApple.listenerCount()).toBe(0);
        })
    );

    it.effect('interrupts instead of failing when the native request is cancelled and throwOnInterrupt is set', () =>
        Effect.gen(function* () {
            configureError(AppleErrorCodeEnum.CANCELLED);

            const exit = yield* Effect.exit(generate({ throwOnInterrupt: true }));

            expect(Exit.hasInterrupts(exit)).toBe(true);
        })
    );

    it.effect('fails with AiInvokeError and cancels the native request when no answer arrives within a minute', () =>
        Effect.gen(function* () {
            fakeApple.configure({ script: () => Promise.withResolvers<void>().promise });

            const exit = yield* runWithClock(generate());

            expect(Exit.isFailure(exit)).toBe(true);
            expect(fakeApple.calls.cancelledRequestIds).toEqual([fakeApple.calls.starts[0]?.requestId]);
        })
    );
});
