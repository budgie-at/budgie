import type { AiLanguageModelEnum } from '@budgie/contracts';

export const getOnboardingAiSettings = (aiLanguageModel: AiLanguageModelEnum) =>
    ({
        isAiEnabled: true,
        isAiVoiceInputEnabled: true,
        isAiSuggestionsEnabled: true,
        isAiTranslationsEnabled: true,
        isAiChatEnabled: true,
        aiLanguageModel
    }) as const;
