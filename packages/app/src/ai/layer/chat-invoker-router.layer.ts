import { ChatInvoker } from '@budgie/ai';
import { AiLanguageModelEnum, SettingsRepository } from '@budgie/contracts';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { AppleChatService } from '../service/apple-chat.service';
import { ChatService } from '../service/chat.service';

import type { ChatInvokerInterface, GenerateOptionsInterface } from '@budgie/ai';

export const makeChatInvokerRouter = Effect.gen(function* () {
    const settingsRepository = yield* SettingsRepository;
    const appleChatService = yield* AppleChatService;
    const chatService = yield* ChatService;

    const qwenInvoker: ChatInvokerInterface = {
        isReady: Effect.sync(() => chatService.isReady),
        generate: (systemPrompt: string, userMessage: string, options?: GenerateOptionsInterface) =>
            chatService.generate(systemPrompt, userMessage, options)
    };
    const selectedInvoker = Effect.suspend(() => settingsRepository.getSettings()).pipe(
        Effect.orDie,
        Effect.flatMap(settings =>
            settings.aiLanguageModel === AiLanguageModelEnum.APPLE_FOUNDATION
                ? Effect.map(appleChatService.isReady, isAppleReady => (isAppleReady ? appleChatService : qwenInvoker))
                : Effect.succeed(qwenInvoker)
        )
    );

    return {
        isReady: Effect.flatMap(selectedInvoker, invoker => invoker.isReady),
        generate: (systemPrompt: string, userMessage: string, options?: GenerateOptionsInterface) =>
            Effect.flatMap(selectedInvoker, invoker => invoker.generate(systemPrompt, userMessage, options))
    };
});

export const chatInvokerRouterLayer = Layer.effect(ChatInvoker, makeChatInvokerRouter).pipe(
    Layer.provide([SettingsRepository.layer, AppleChatService.layer, ChatService.layer])
);
