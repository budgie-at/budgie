import { LanguageEnum } from '../../@generic/enum/language.enum';
import { ThemeEnum } from '../../@generic/enum/theme.enum';
import { ThemePresetEnum } from '../../theme/enum/theme-preset.enum';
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
    activeThemeKey: ThemePresetEnum.DEFAULT_SYSTEM,
    activeCustomThemeId: null,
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
