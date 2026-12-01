import { AiLanguageModelEnum, SettingsRepository } from '@budgie/contracts';
import { APPLE_FOUNDATION_FINANCE_CHAT_PROFILE, FinanceChatEventEnum, QWEN_1_7B_FINANCE_CHAT_PROFILE } from '@budgie/finance-chat';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Stream from 'effect/Stream';
import { vi } from 'vitest';

import { AppleFinanceChatAdapter } from '../src/finance-chat/service/apple-finance-chat-adapter.service';
import { FinanceChatModelRouter } from '../src/finance-chat/service/finance-chat-model-router.service';
import { LlamaFinanceChatAdapter } from '../src/finance-chat/service/llama-finance-chat-adapter.service';
import { DEFAULT_SETTINGS } from '../src/settings/constants/default-settings.constant';

import { inertDbLayer } from './fixture/inert-db-layer';

import type { FinanceChatRequestInterface } from '@budgie/finance-chat';

vi.mock('react-native', () => import('./fixture/react-native-module'));

vi.mock('expo-constants', () => import('./fixture/expo-constants-module'));

vi.mock('../src/finance-chat/service/llama-finance-chat-adapter.service', async () => ({
    LlamaFinanceChatAdapter: (await import('./fixture/mock-modules')).tagModule('LlamaAdapter')
}));

vi.mock('../src/finance-chat/service/apple-finance-chat-adapter.service', async () => ({
    AppleFinanceChatAdapter: (await import('./fixture/mock-modules')).tagModule('AppleAdapter')
}));

const state = { model: AiLanguageModelEnum.QWEN_1_7B };

const REQUEST: FinanceChatRequestInterface = {
    instructions: 'system',
    history: [],
    question: 'q',
    tools: [],
    profile: QWEN_1_7B_FINANCE_CHAT_PROFILE
};

const routerLayer = Layer.effect(FinanceChatModelRouter, FinanceChatModelRouter.make).pipe(
    Layer.provide([
        Layer.mock(SettingsRepository)({ getSettings: () => Effect.succeed({ ...DEFAULT_SETTINGS, aiLanguageModel: state.model }) }),
        Layer.mock(LlamaFinanceChatAdapter)({
            profile: Effect.succeed(QWEN_1_7B_FINANCE_CHAT_PROFILE),
            respond: () => Stream.make({ type: FinanceChatEventEnum.ANSWER_DONE, text: 'from qwen' }),
            countTokens: () => Effect.succeed(11)
        }),
        Layer.mock(AppleFinanceChatAdapter)({
            profile: Effect.succeed(APPLE_FOUNDATION_FINANCE_CHAT_PROFILE),
            respond: () => Stream.make({ type: FinanceChatEventEnum.ANSWER_DONE, text: 'from apple' }),
            countTokens: () => Effect.succeed(5)
        })
    ]),
    Layer.provideMerge(inertDbLayer)
);

describe('FinanceChatModelRouter', () => {
    it.effect('delegates to the Qwen adapter while Qwen is selected', () =>
        Effect.gen(function* () {
            state.model = AiLanguageModelEnum.QWEN_1_7B;
            const router = yield* FinanceChatModelRouter;

            expect(yield* router.profile).toEqual(QWEN_1_7B_FINANCE_CHAT_PROFILE);
            expect(yield* router.countTokens('hello')).toBe(11);
            expect(yield* Stream.runCollect(router.respond(REQUEST, () => Effect.succeed('')))).toEqual([
                { type: FinanceChatEventEnum.ANSWER_DONE, text: 'from qwen' }
            ]);
        }).pipe(Effect.provide(routerLayer))
    );

    it.effect('reads the setting on every call so a change applies to the next question', () =>
        Effect.gen(function* () {
            state.model = AiLanguageModelEnum.QWEN_1_7B;
            const router = yield* FinanceChatModelRouter;

            expect((yield* router.profile).contextTokens).toBe(QWEN_1_7B_FINANCE_CHAT_PROFILE.contextTokens);

            state.model = AiLanguageModelEnum.APPLE_FOUNDATION;

            expect(yield* router.profile).toEqual(APPLE_FOUNDATION_FINANCE_CHAT_PROFILE);
        }).pipe(Effect.provide(routerLayer))
    );

    it.effect('delegates to the Apple adapter while Apple Foundation Models is selected', () =>
        Effect.gen(function* () {
            state.model = AiLanguageModelEnum.APPLE_FOUNDATION;
            const router = yield* FinanceChatModelRouter;

            expect(yield* router.profile).toEqual(APPLE_FOUNDATION_FINANCE_CHAT_PROFILE);
            expect(yield* router.countTokens('hello')).toBe(5);
            expect(yield* Stream.runCollect(router.respond(REQUEST, () => Effect.succeed('')))).toEqual([
                { type: FinanceChatEventEnum.ANSWER_DONE, text: 'from apple' }
            ]);
        }).pipe(Effect.provide(routerLayer))
    );
});
