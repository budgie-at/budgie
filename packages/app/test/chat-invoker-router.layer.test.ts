import { vi } from 'bun:test';

import { ChatInvoker } from '@budgie/ai';
import { AiLanguageModelEnum, DEFAULT_SETTINGS, SettingsRepository } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { makeChatInvokerRouter } from '../src/ai/layer/chat-invoker-router.layer';
import { AiModelDownloadService } from '../src/ai/service/ai-model-download.service';
import { AppleChatService } from '../src/ai/service/apple-chat.service';

import { inertDbLayer } from './fixture/inert-db-layer';
import { mockChatServiceLayer } from './fixture/mock-chat-service-layer';

vi.mock('react-native', () => import('./fixture/react-native-module'));
vi.mock('expo-constants', () => import('./fixture/expo-constants-module'));
vi.mock('../modules/apple-foundation-models', () => import('./fixture/apple-foundation-models-module'));
vi.mock('../src/ai/service/ai-model-download.service', () => import('./fixture/ai-model-download-service-module'));
vi.mock('../src/ai/service/chat.service', () => import('./fixture/chat-service-module'));

const selection = { model: AiLanguageModelEnum.QWEN_1_7B, isAppleReady: true };

const makeRouterLayer = (isQwenReady = false) =>
    Layer.effect(ChatInvoker, makeChatInvokerRouter).pipe(
        Layer.provide([
            Layer.mock(SettingsRepository)({
                getSettings: () => Effect.sync(() => ({ ...DEFAULT_SETTINGS, aiLanguageModel: selection.model }))
            }),
            Layer.mock(AppleChatService)({
                isReady: Effect.sync(() => selection.isAppleReady),
                generate: (_systemPrompt: string, userMessage: string) => Effect.succeed(`apple:${userMessage}`)
            }),
            mockChatServiceLayer(
                Layer.mock(AiModelDownloadService)({ modelPath: () => null }),
                { generate: (_systemPrompt: string, userMessage: string) => Effect.succeed(`qwen:${userMessage}`) },
                isQwenReady
            )
        ])
    );

const withRouter = <A>(use: (invoker: ChatInvoker['Service']) => Effect.Effect<A, unknown>, isQwenReady = false) =>
    Effect.flatMap(ChatInvoker, use).pipe(Effect.provide(Layer.merge(makeRouterLayer(isQwenReady), inertDbLayer)));

describe('chatInvokerRouterLayer', () => {
    it.effect('delegates generate to the invoker of the model chosen in settings on every call', () =>
        Effect.gen(function* () {
            selection.model = AiLanguageModelEnum.QWEN_1_7B;
            const qwenText = yield* withRouter(invoker => invoker.generate('system', 'hello').pipe(Effect.provide(inertDbLayer)));

            selection.model = AiLanguageModelEnum.APPLE_FOUNDATION;
            const appleText = yield* withRouter(invoker => invoker.generate('system', 'hello').pipe(Effect.provide(inertDbLayer)));

            expect([qwenText, appleText]).toEqual(['qwen:hello', 'apple:hello']);
        })
    );

    it.effect('reports the readiness of the chosen model', () =>
        Effect.gen(function* () {
            selection.isAppleReady = true;
            selection.model = AiLanguageModelEnum.QWEN_1_7B;
            const isQwenReady = yield* withRouter(invoker => invoker.isReady.pipe(Effect.provide(inertDbLayer)));

            selection.model = AiLanguageModelEnum.APPLE_FOUNDATION;
            const isAppleReady = yield* withRouter(invoker => invoker.isReady.pipe(Effect.provide(inertDbLayer)));

            expect([isQwenReady, isAppleReady]).toEqual([false, true]);
        })
    );

    it.effect('falls back to Qwen when Apple Intelligence is selected but not ready for the app language', () =>
        Effect.gen(function* () {
            selection.model = AiLanguageModelEnum.APPLE_FOUNDATION;
            selection.isAppleReady = false;

            const isReady = yield* withRouter(invoker => invoker.isReady.pipe(Effect.provide(inertDbLayer)), true);
            const text = yield* withRouter(invoker => invoker.generate('system', 'привіт').pipe(Effect.provide(inertDbLayer)), true);

            expect(isReady).toBe(true);
            expect(text).toBe('qwen:привіт');
            selection.isAppleReady = true;
        })
    );
});
