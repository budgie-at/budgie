import { AiLanguageModelEnum } from '@budgie/contracts';

import { AiSubsystemNameEnum } from '../enum/ai-subsystem-name.enum';

import type { AiFeatureSettingsInterface } from '../interface/ai-feature-settings.interface';

export const getEnabledAiSubsystems = (settings: AiFeatureSettingsInterface): ReadonlySet<AiSubsystemNameEnum> => {
    const isQwen = settings.aiLanguageModel === AiLanguageModelEnum.QWEN_1_7B;
    const isChatModelNeeded = settings.isAiVoiceInputEnabled || settings.isAiTranslationsEnabled || settings.isAiChatEnabled;

    return new Set([
        ...(isQwen && isChatModelNeeded ? [AiSubsystemNameEnum.CHAT] : []),
        ...(settings.isAiVoiceInputEnabled ? [AiSubsystemNameEnum.EMBEDDING, AiSubsystemNameEnum.STT] : []),
        ...(settings.isAiSuggestionsEnabled ? [AiSubsystemNameEnum.EMBEDDING] : [])
    ]);
};
