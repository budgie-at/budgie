import { AiLanguageModelEnum, SettingsRepository } from '@budgie/contracts';
import { FinanceChatEventEnum, BUDGIE_LITE_FINANCE_CHAT_PROFILE } from '@budgie/finance-chat';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Stream from 'effect/Stream';

import { AiSubsystemNameEnum } from '../../ai/enum/ai-subsystem-name.enum';
import { AiModelResidencyService } from '../../ai/service/ai-model-residency.service';
import { FINANCE_CHAT_TEXT_RESET } from '../../ai/utils/ai-constants.util';

import { AppleFinanceChatAdapter } from './apple-finance-chat-adapter.service';
import { LlamaFinanceChatAdapter } from './llama-finance-chat-adapter.service';

import type { Db } from '@budgie/contracts';
import type {
    FinanceChatModelError,
    FinanceChatModelEvent,
    FinanceChatModelInterface,
    FinanceChatRequestInterface,
    FinanceToolExecutor,
    UnsupportedLanguageError
} from '@budgie/finance-chat';

export class FinanceChatModelRouter extends Context.Service<FinanceChatModelRouter>()('@budgie/app/FinanceChatModelRouter', {
    make: Effect.gen(function* () {
        const settingsRepository = yield* SettingsRepository;
        const llamaAdapter = yield* LlamaFinanceChatAdapter;
        const appleAdapter = yield* AppleFinanceChatAdapter;
        const residencyService = yield* AiModelResidencyService;

        const models = {
            [AiLanguageModelEnum.APPLE_FOUNDATION]: appleAdapter,
            [AiLanguageModelEnum.QWEN_1_7B]: llamaAdapter
        } satisfies Record<AiLanguageModelEnum, FinanceChatModelInterface>;
        const selectedModelKey = Effect.suspend(() => settingsRepository.getSettings()).pipe(
            Effect.map(settings => settings.aiLanguageModel),
            Effect.orDie
        );
        const selectedModel = Effect.map(selectedModelKey, model => models[model]);

        const respondWithFallback = (
            request: FinanceChatRequestInterface,
            executeTool: FinanceToolExecutor,
            error: UnsupportedLanguageError
        ): Stream.Stream<FinanceChatModelEvent, FinanceChatModelError, Db> =>
            Stream.unwrap(
                Effect.gen(function* () {
                    const isAcquired = yield* Effect.acquireRelease(
                        residencyService.acquireDownloaded(AiSubsystemNameEnum.CHAT),
                        acquired => (acquired ? residencyService.release(AiSubsystemNameEnum.CHAT) : Effect.void)
                    );

                    if (!isAcquired) {
                        return Stream.fail(error);
                    }

                    return Stream.concat(
                        Stream.succeed<FinanceChatModelEvent>({ type: FinanceChatEventEnum.TEXT_SNAPSHOT, text: FINANCE_CHAT_TEXT_RESET }),
                        llamaAdapter
                            .respond({ ...request, profile: BUDGIE_LITE_FINANCE_CHAT_PROFILE }, executeTool)
                            .pipe(Stream.catchTags({ ChatModelUnavailableError: () => Stream.fail(error) }))
                    );
                })
            );

        return {
            profile: Effect.flatMap(selectedModel, model => model.profile),
            respond: (request: FinanceChatRequestInterface, executeTool: FinanceToolExecutor) =>
                Stream.unwrap(
                    Effect.map(selectedModelKey, model =>
                        model === AiLanguageModelEnum.APPLE_FOUNDATION
                            ? appleAdapter.respond(request, executeTool).pipe(
                                  Stream.catchTags({
                                      UnsupportedLanguageError: error => respondWithFallback(request, executeTool, error)
                                  })
                              )
                            : llamaAdapter.respond(request, executeTool)
                    )
                ),
            countTokens: (text: string) => Effect.flatMap(selectedModel, model => model.countTokens(text))
        };
    })
}) {
    static readonly layer = Layer.effect(FinanceChatModelRouter, FinanceChatModelRouter.make).pipe(
        Layer.provide([
            SettingsRepository.layer,
            LlamaFinanceChatAdapter.layer,
            AppleFinanceChatAdapter.layer,
            AiModelResidencyService.layer
        ])
    );
}
