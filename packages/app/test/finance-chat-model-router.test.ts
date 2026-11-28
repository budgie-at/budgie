import {
    APPLE_FOUNDATION_FINANCE_CHAT_PROFILE,
    ChatModelUnavailableReasonEnum,
    FinanceChatEventEnum,
    QWEN_1_7B_FINANCE_CHAT_PROFILE
} from '@budgie/ai';
import { FinanceChatModelEnum, SettingsRepository } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Stream from 'effect/Stream';
import { vi } from 'vitest';

import { FinanceChatModelRouter } from '../src/finance-chat/service/finance-chat-model-router.service';
import { LlamaFinanceChatAdapter } from '../src/finance-chat/service/llama-finance-chat-adapter.service';
import { DEFAULT_SETTINGS } from '../src/settings/constants/default-settings.constant';

import { inertDbLayer } from './fixture/inert-db-layer';

import type { FinanceChatRequestInterface } from '@budgie/ai';

vi.mock('react-native', async () => (await import('./fixture/mock-modules')).reactNativeModule());

vi.mock('expo-constants', async () => (await import('./fixture/mock-modules')).expoConstantsModule());

vi.mock('../src/finance-chat/service/llama-finance-chat-adapter.service', async () => ({
    LlamaFinanceChatAdapter: (await import('./fixture/mock-modules')).tagModule('LlamaAdapter')
}));

const state = { model: FinanceChatModelEnum.QWEN_1_7B };

const REQUEST: FinanceChatRequestInterface = {
    instructions: 'system',
    history: [],
    question: 'q',
    tools: [],
    profile: QWEN_1_7B_FINANCE_CHAT_PROFILE
};

const routerLayer = Layer.effect(FinanceChatModelRouter, FinanceChatModelRouter.make).pipe(
    Layer.provide([
        Layer.mock(SettingsRepository)({ getSettings: () => Effect.succeed({ ...DEFAULT_SETTINGS, financeChatModel: state.model }) }),
        Layer.mock(LlamaFinanceChatAdapter)({
            profile: Effect.succeed(QWEN_1_7B_FINANCE_CHAT_PROFILE),
            respond: () => Stream.make({ type: FinanceChatEventEnum.ANSWER_DONE, text: 'from qwen' }),
            countTokens: () => Effect.succeed(11)
        })
    ]),
    Layer.provideMerge(inertDbLayer)
);

describe('FinanceChatModelRouter', () => {
    it.effect('delegates to the Qwen adapter while Qwen is selected', () =>
        Effect.gen(function* () {
            state.model = FinanceChatModelEnum.QWEN_1_7B;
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
            state.model = FinanceChatModelEnum.QWEN_1_7B;
            const router = yield* FinanceChatModelRouter;

            expect((yield* router.profile).contextTokens).toBe(QWEN_1_7B_FINANCE_CHAT_PROFILE.contextTokens);

            state.model = FinanceChatModelEnum.APPLE_FOUNDATION;

            expect(yield* router.profile).toEqual(APPLE_FOUNDATION_FINANCE_CHAT_PROFILE);
        }).pipe(Effect.provide(routerLayer))
    );

    it.effect('reports the Apple model as unavailable on this platform until its adapter exists', () =>
        Effect.gen(function* () {
            state.model = FinanceChatModelEnum.APPLE_FOUNDATION;
            const router = yield* FinanceChatModelRouter;

            const error = yield* router.respond(REQUEST, () => Effect.succeed('')).pipe(Stream.runCollect, Effect.flip);

            expect(error).toMatchObject({ _tag: 'ChatModelUnavailableError', reason: ChatModelUnavailableReasonEnum.PLATFORM });
            expect(yield* router.countTokens('123456789')).toBe(3);
        }).pipe(Effect.provide(routerLayer))
    );
});
