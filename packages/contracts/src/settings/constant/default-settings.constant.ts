import { LanguageEnum } from '../../@generic/enum/language.enum';
import { ThemeEnum } from '../../@generic/enum/theme.enum';
import { AiLanguageModelEnum } from '../enum/ai-language-model.enum';

import type { SettingsEntityInterface } from '../entity/settings-entity.interface';

export const DEFAULT_SETTINGS = {
    id: 0,
    deletedAt: null,
    showCents: true,
    defaultAccountId: 0,
    isPinEnabled: false,
    createdAt: new Date(),
    updatedAt: new Date(),
    theme: ThemeEnum.SYSTEM,
    defaultInstrumentId: 0,
    isVibrationEnabled: true,
    isBiometricEnabled: false,
    language: LanguageEnum.EN,
    isScreenshotProtectionEnabled: false,
    applyMccDefaultCategory: true,
    isBudgetWidgetEnabled: true,
    isBudgetPushEnabled: false,
    isOnboardingCompleted: false,
    onboardingStep: 0,
    isAiEnabled: false,
    isAiVoiceInputEnabled: false,
    isAiSuggestionsEnabled: false,
    isAiTranslationsEnabled: false,
    isAiChatEnabled: false,
    aiLanguageModel: AiLanguageModelEnum.QWEN_1_7B,
    isFinanceChatModelNoticeDismissed: false,
    isAiWifiOnly: true,
    isRunwayPillEnabled: true,
    isRunwayCryptoIncluded: false,
    lastBackupAt: null,
    isAiNoteHintShown: false,
    cloudBackupEnabled: true,
    lastCloudBackupRowCount: null,
    lastCloudBackupAt: null,
    cloudSyncEnabled: true,
    lineageId: null,
    cloudUserRecordName: null,
    householdShareEverything: false,
    cryptoStrictValuationVersion: 0,
    yieldTagRepairVersion: 0
} satisfies SettingsEntityInterface;
