import { vi } from 'bun:test';

import { AiLanguageModelEnum, DEFAULT_SETTINGS, SettingsRepository } from '@budgie/contracts';
import {
    APPLE_FOUNDATION_FINANCE_CHAT_PROFILE,
    BUDGIE_LITE_FINANCE_CHAT_PROFILE,
    UnsupportedLanguageError
} from '@budgie/finance-chat';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Semaphore from 'effect/Semaphore';
import * as Stream from 'effect/Stream';

import { AiSubsystemNameEnum } from '../src/ai/enum/ai-subsystem-name.enum';
import { AiModelResidencyService } from '../src/ai/service/ai-model-residency.service';
import { FINANCE_CHAT_MODEL_ACTIVITY } from '../src/finance-chat/constant/finance-chat-model-activity.constant';
import { AppleFinanceChatAdapter } from '../src/finance-chat/service/apple-finance-chat-adapter.service';
import { FinanceChatModelRouter } from '../src/finance-chat/service/finance-chat-model-router.service';
import { LlamaFinanceChatAdapter } from '../src/finance-chat/service/llama-finance-chat-adapter.service';

import { inertDbLayer } from './fixture/inert-db-layer';

import type { FinanceChatRequestInterface } from '@budgie/finance-chat';

vi.mock('expo-constants', () => import('./fixture/expo-constants-module'));

vi.mock('react-native', () => import('./fixture/react-native-module'));

vi.mock('../src/ai/service/ai-model-residency.service', () => import('./fixture/ai-model-residency-service-module'));

vi.mock('../src/finance-chat/service/llama-finance-chat-adapter.service', async () => ({
    LlamaFinanceChatAdapter: (await import('./fixture/mock-modules')).tagModule('LlamaAdapter')
}));

vi.mock('../src/finance-chat/service/apple-finance-chat-adapter.service', async () => ({
    AppleFinanceChatAdapter: (await import('./fixture/mock-modules')).tagModule('AppleAdapter')
}));

const state: {
    model: AiLanguageModelEnum;
    isAppleLanguageUnsupported: boolean;
    isFallbackAvailable: boolean;
    events: string[];
    llamaRequests: FinanceChatRequestInterface[];
} = {
    model: AiLanguageModelEnum.QWEN_1_7B,
    isAppleLanguageUnsupported: false,
    isFallbackAvailable: true,
    events: [],
    llamaRequests: []
};

const REQUEST: FinanceChatRequestInterface = {
    instructions: 'system',
    question: 'q',
    tools: [],
    profile: APPLE_FOUNDATION_FINANCE_CHAT_PROFILE
};

const routerLayer = Layer.effect(FinanceChatModelRouter, FinanceChatModelRouter.make).pipe(
    Layer.provide([
        Layer.mock(SettingsRepository)({ getSettings: () => Effect.succeed({ ...DEFAULT_SETTINGS, aiLanguageModel: state.model }) }),
        Layer.mock(LlamaFinanceChatAdapter)({
            profile: Effect.succeed(BUDGIE_LITE_FINANCE_CHAT_PROFILE),
            respond: request =>
                Stream.fromEffect(
                    Effect.sync(() => {
                        state.llamaRequests.push(request);
                        state.events.push('llama:respond');

                        return FINANCE_CHAT_MODEL_ACTIVITY;
                    })
                ),
            countTokens: () => Effect.succeed(11)
        }),
        Layer.mock(AppleFinanceChatAdapter)({
            profile: Effect.succeed(APPLE_FOUNDATION_FINANCE_CHAT_PROFILE),
            respond: () =>
                state.isAppleLanguageUnsupported
                    ? Stream.fail(UnsupportedLanguageError.make())
                    : Stream.fromEffect(
                          Effect.sync(() => {
                              state.events.push('apple:respond');

                              return FINANCE_CHAT_MODEL_ACTIVITY;
                          })
                      ),
            countTokens: () => Effect.succeed(5)
        }),
        Layer.mock(AiModelResidencyService)({
            drainLock: Semaphore.makeUnsafe(1),
            acquireDownloaded: subsystem =>
                Effect.sync(() => {
                    state.events.push(`acquire:${subsystem}`);

                    return state.isFallbackAvailable;
                }),
            release: subsystem =>
                Effect.sync(() => {
                    state.events.push(`release:${subsystem}`);
                })
        })
    ]),
    Layer.provideMerge(inertDbLayer)
);

describe('FinanceChatModelRouter', () => {
    it.effect('delegates to the Qwen adapter while Qwen is selected', () =>
        Effect.gen(function* () {
            state.model = AiLanguageModelEnum.QWEN_1_7B;
            state.isAppleLanguageUnsupported = false;
            state.events = [];
            const router = yield* FinanceChatModelRouter;

            expect(yield* router.profile).toEqual(BUDGIE_LITE_FINANCE_CHAT_PROFILE);
            expect(yield* router.countTokens('hello')).toBe(11);
            expect(yield* Stream.runCollect(router.respond(REQUEST, () => Effect.succeed('')))).toEqual([FINANCE_CHAT_MODEL_ACTIVITY]);
            expect(state.events).toEqual(['llama:respond']);
        }).pipe(Effect.provide(routerLayer))
    );

    it.effect('reads the setting on every call so a change applies to the next question', () =>
        Effect.gen(function* () {
            state.model = AiLanguageModelEnum.QWEN_1_7B;
            state.isAppleLanguageUnsupported = false;
            const router = yield* FinanceChatModelRouter;

            expect((yield* router.profile).contextTokens).toBe(BUDGIE_LITE_FINANCE_CHAT_PROFILE.contextTokens);

            state.model = AiLanguageModelEnum.APPLE_FOUNDATION;

            expect(yield* router.profile).toEqual(APPLE_FOUNDATION_FINANCE_CHAT_PROFILE);
        }).pipe(Effect.provide(routerLayer))
    );

    it.effect('delegates to the Apple adapter while Apple Foundation Models is selected', () =>
        Effect.gen(function* () {
            state.model = AiLanguageModelEnum.APPLE_FOUNDATION;
            state.isAppleLanguageUnsupported = false;
            state.events = [];
            const router = yield* FinanceChatModelRouter;

            expect(yield* router.profile).toEqual(APPLE_FOUNDATION_FINANCE_CHAT_PROFILE);
            expect(yield* router.countTokens('hello')).toBe(5);
            expect(yield* Stream.runCollect(router.respond(REQUEST, () => Effect.succeed('')))).toEqual([FINANCE_CHAT_MODEL_ACTIVITY]);
            expect(state.events).toEqual(['apple:respond']);
        }).pipe(Effect.provide(routerLayer))
    );

    it.effect('falls back to Budgie Lite with its profile and releases the lease after streaming when Apple rejects the language', () =>
        Effect.gen(function* () {
            state.model = AiLanguageModelEnum.APPLE_FOUNDATION;
            state.isAppleLanguageUnsupported = true;
            state.isFallbackAvailable = true;
            state.events = [];
            state.llamaRequests = [];
            const router = yield* FinanceChatModelRouter;

            const events = yield* Stream.runCollect(router.respond(REQUEST, () => Effect.succeed('')));

            expect(events).toEqual([FINANCE_CHAT_MODEL_ACTIVITY, FINANCE_CHAT_MODEL_ACTIVITY]);
            expect(state.llamaRequests[0]?.profile).toEqual(BUDGIE_LITE_FINANCE_CHAT_PROFILE);
            expect(state.events).toEqual([`acquire:${AiSubsystemNameEnum.CHAT}`, 'llama:respond', `release:${AiSubsystemNameEnum.CHAT}`]);
        }).pipe(Effect.provide(routerLayer))
    );

    it.effect('preserves UnsupportedLanguageError when Budgie Lite cannot be acquired for fallback', () =>
        Effect.gen(function* () {
            state.model = AiLanguageModelEnum.APPLE_FOUNDATION;
            state.isAppleLanguageUnsupported = true;
            state.isFallbackAvailable = false;
            state.events = [];
            const router = yield* FinanceChatModelRouter;

            const error = yield* router.respond(REQUEST, () => Effect.succeed('')).pipe(Stream.runCollect, Effect.flip);

            expect(error).toMatchObject({ _tag: 'UnsupportedLanguageError' });
            expect(state.events).toEqual([`acquire:${AiSubsystemNameEnum.CHAT}`]);
        }).pipe(Effect.provide(routerLayer))
    );
});
