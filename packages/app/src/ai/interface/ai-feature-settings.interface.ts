import type { FinanceChatModelEnum } from '@budgie/contracts';

export interface AiFeatureSettingsInterface {
    readonly isAiVoiceInputEnabled: boolean;
    readonly isAiSuggestionsEnabled: boolean;
    readonly isAiTranslationsEnabled: boolean;
    readonly isAiChatEnabled: boolean;
    readonly financeChatModel: FinanceChatModelEnum;
}
