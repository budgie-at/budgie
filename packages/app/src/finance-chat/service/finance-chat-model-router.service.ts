import { FinanceChatModelEnum, SettingsRepository } from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Stream from 'effect/Stream';

import { AppleFinanceChatAdapter } from './apple-finance-chat-adapter.service';
import { LlamaFinanceChatAdapter } from './llama-finance-chat-adapter.service';

import type { FinanceChatModelInterface } from '@budgie/ai';

export class FinanceChatModelRouter extends Context.Service<FinanceChatModelRouter>()('@budgie/app/FinanceChatModelRouter', {
    make: Effect.gen(function* () {
        const settingsRepository = yield* SettingsRepository;
        const llamaAdapter = yield* LlamaFinanceChatAdapter;
        const appleAdapter = yield* AppleFinanceChatAdapter;

        const models = {
            [FinanceChatModelEnum.APPLE_FOUNDATION]: appleAdapter,
            [FinanceChatModelEnum.QWEN_1_7B]: llamaAdapter
        } satisfies Record<FinanceChatModelEnum, FinanceChatModelInterface>;
        const selectedModel = Effect.suspend(() => settingsRepository.getSettings()).pipe(
            Effect.map(settings => models[settings.financeChatModel]),
            Effect.orDie
        );

        return {
            profile: Effect.flatMap(selectedModel, model => model.profile),
            respond: (...args: Parameters<FinanceChatModelInterface['respond']>) =>
                Stream.unwrap(Effect.map(selectedModel, model => model.respond(...args))),
            countTokens: (text: string) => Effect.flatMap(selectedModel, model => model.countTokens(text))
        };
    })
}) {
    static readonly layer = Layer.effect(FinanceChatModelRouter, FinanceChatModelRouter.make).pipe(
        Layer.provide([SettingsRepository.layer, LlamaFinanceChatAdapter.layer, AppleFinanceChatAdapter.layer])
    );
}
