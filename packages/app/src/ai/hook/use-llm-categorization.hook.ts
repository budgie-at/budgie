import { AITransactionInterface, findAccountByCurrency } from '@budgie/ai';
import { EmbeddingSuggestionService } from '@budgie/categorization';
import {
    AccountWithInstrumentEntityInterface,
    AiLanguageModelEnum,
    CategoryEntityInterface,
    LanguageEnum,
    SettingsRepository,
    TransactionTypeEnum
} from '@budgie/contracts';
import * as Cause from 'effect/Cause';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import { useReducer } from 'react';

import { isNotEmptyArray } from '@rnw-community/shared';

import { createLazyServiceLoader } from '../../@generic/utils/create-lazy-service-loader.util';
import { useSearchAccountsSortedQuery } from '../../account/query/use-search-accounts-sorted.query';
import { useNonSystemCategoriesQuery } from '../../category/query/use-non-system-categories.query';
import { AiSubsystemNameEnum } from '../enum/ai-subsystem-name.enum';
import { LlmCategorizationActionTypeEnum } from '../enum/llm-categorization-action-type.enum';
import { VoiceInputStateEnum } from '../enum/voice-input-state.enum';
import { LlmCategorizationActionInterface } from '../interface/llm-categorization-action.interface';
import { LlmCategorizationStateInterface } from '../interface/llm-categorization-state.interface';
import { AiModelResidencyService } from '../service/ai-model-residency.service';
import { getAiErrorMessage } from '../utils/get-ai-error-message.util';

import type { AppServices } from '../../@generic/runtime/app.runtime';

const QWEN_VOICE_SUBSYSTEMS = [AiSubsystemNameEnum.CHAT, AiSubsystemNameEnum.EMBEDDING] as const;
const APPLE_VOICE_SUBSYSTEMS = [AiSubsystemNameEnum.EMBEDDING] as const;

const withVoiceLlmService = createLazyServiceLoader(
    () => Promise.all([import('@budgie/ai'), import('../layer/chat-invoker-router.layer')]),
    ([{ VoiceLlmService }, { chatInvokerRouterLayer }]) => ({
        service: VoiceLlmService,
        layer: VoiceLlmService.layer.pipe(Layer.provide(chatInvokerRouterLayer))
    })
);

interface UseLlmCategorizationReturnInterface {
    readonly status: VoiceInputStateEnum;
    readonly transactions: AITransactionInterface[];
    readonly error: string | null;
    readonly categorize: (text: string) => Effect.Effect<AITransactionInterface[], Cause.YieldableError, AppServices>;
    readonly reset: () => void;
}

const INITIAL_STATE: LlmCategorizationStateInterface = { status: VoiceInputStateEnum.IDLE, transactions: [], error: null };

const reducer = (state: LlmCategorizationStateInterface, action: LlmCategorizationActionInterface): LlmCategorizationStateInterface => {
    if (action.type === LlmCategorizationActionTypeEnum.CATEGORIZATION_STARTED) {
        return { status: VoiceInputStateEnum.PROCESSING, transactions: [], error: null };
    }
    if (action.type === LlmCategorizationActionTypeEnum.CATEGORIZATION_SUCCEEDED) {
        return { ...state, status: VoiceInputStateEnum.DONE, transactions: action.transactions };
    }
    if (action.type === LlmCategorizationActionTypeEnum.CATEGORIZATION_FAILED) {
        return { ...state, status: VoiceInputStateEnum.ERROR, error: action.error };
    }

    return INITIAL_STATE;
};

const suggestCategoryFor = (description: string, categories: CategoryEntityInterface[]) =>
    isNotEmptyArray(categories)
        ? Effect.flatMap(EmbeddingSuggestionService, embeddingSuggestionService =>
              Effect.map(
                  embeddingSuggestionService.suggestCategories(categories, description, null, description, '', null),
                  suggestions => suggestions[0] ?? null
              )
          )
        : Effect.succeed(null);

const extractAndMapTransactions = Effect.fn('useLlmCategorization.extractAndMapTransactions')(function* (
    text: string,
    language: LanguageEnum,
    accounts: AccountWithInstrumentEntityInterface[],
    categories: CategoryEntityInterface[]
) {
    const extracted = yield* withVoiceLlmService(voiceLlmService => voiceLlmService.extractTransactions(text, language));

    if (!isNotEmptyArray(extracted)) {
        return yield* Effect.die(new Error('Failed to extract transactions from text'));
    }

    return yield* Effect.forEach(
        extracted,
        item =>
            Effect.map(suggestCategoryFor(item.description, categories), (category): AITransactionInterface => ({
                category,
                amount: item.amount,
                currency: item.currency,
                account: findAccountByCurrency(accounts, item.currency),
                type: TransactionTypeEnum.EXPENSE,
                comment: item.description
            })),
        { concurrency: 'unbounded' }
    );
});

const runVoiceCategorization = (text: string, accounts: AccountWithInstrumentEntityInterface[], categories: CategoryEntityInterface[]) =>
    Effect.gen(function* () {
        const aiModelResidencyService = yield* AiModelResidencyService;
        const settings = yield* SettingsRepository.pipe(Effect.flatMap(settingsRepository => settingsRepository.getSettings()));
        const subsystems = settings.aiLanguageModel === AiLanguageModelEnum.QWEN_1_7B ? QWEN_VOICE_SUBSYSTEMS : APPLE_VOICE_SUBSYSTEMS;

        return yield* Effect.acquireUseRelease(
            Effect.forEach(subsystems, subsystem => aiModelResidencyService.acquire(subsystem), { concurrency: 'unbounded' }),
            () => extractAndMapTransactions(text, settings.language, accounts, categories),
            () => Effect.forEach(subsystems, subsystem => aiModelResidencyService.release(subsystem), { discard: true })
        );
    });

export const useLlmCategorization = (): UseLlmCategorizationReturnInterface => {
    const { accounts } = useSearchAccountsSortedQuery();
    const { categories } = useNonSystemCategoriesQuery();
    const [{ status, transactions, error }, dispatch] = useReducer(reducer, INITIAL_STATE);

    const categorize = (text: string) =>
        Effect.sync(() => void dispatch({ type: LlmCategorizationActionTypeEnum.CATEGORIZATION_STARTED })).pipe(
            Effect.andThen(runVoiceCategorization(text, accounts, categories)),
            Effect.tap(results =>
                Effect.sync(() => void dispatch({ type: LlmCategorizationActionTypeEnum.CATEGORIZATION_SUCCEEDED, transactions: results }))
            ),
            Effect.tapCause(cause =>
                Effect.sync(
                    () =>
                        void dispatch({
                            type: LlmCategorizationActionTypeEnum.CATEGORIZATION_FAILED,
                            error: cause.pipe(Cause.squash, getAiErrorMessage)
                        })
                )
            )
        );

    const reset = (): void => {
        dispatch({ type: LlmCategorizationActionTypeEnum.RESET });
    };

    return {
        status,
        transactions,
        error,
        categorize,
        reset
    };
};
