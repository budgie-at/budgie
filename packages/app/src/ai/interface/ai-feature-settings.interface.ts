import type { AiLanguageModelEnum } from '@budgie/contracts';

export interface AiFeatureSettingsInterface {
    readonly isAiVoiceInputEnabled: boolean;
    readonly isAiSuggestionsEnabled: boolean;
    readonly isAiTranslationsEnabled: boolean;
    readonly isAiChatEnabled: boolean;
    readonly aiLanguageModel: AiLanguageModelEnum;
}
