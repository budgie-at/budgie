import { int, sqliteTable, text } from 'drizzle-orm/sqlite-core';

import { LanguageEnum } from '../../@generic/enum/language.enum';
import { ThemeEnum } from '../../@generic/enum/theme.enum';
import { convertEnumToDrizzleEnum } from '../../@generic/utils/convert-enum-to-drizzle-enum.util';
import { withBaseEntityTableColumns } from '../../@generic/utils/with-base-entity-table-columns.util';
import { AccountEntityTable } from '../../account/table/account-entity.table';
import { InstrumentEntityTable } from '../../instrument/table/instrument-entity.table';
import { ThemePresetEnum } from '../../theme/enum/theme-preset.enum';
import { UiThemeEntityTable } from '../../ui-theme/table/ui-theme-entity.table';
import { AiLanguageModelEnum } from '../enum/ai-language-model.enum';

export const SettingsEntityTable = sqliteTable(
    'settings',
    withBaseEntityTableColumns({
        language: text('language', { enum: convertEnumToDrizzleEnum(LanguageEnum) })
            .notNull()
            .default(LanguageEnum.EN)
            .$type<LanguageEnum>(),
        defaultAccountId: int('default_account_id', { mode: 'number' }).references(() => AccountEntityTable.id),
        defaultInstrumentId: int('default_instrument_id', { mode: 'number' }).references(() => InstrumentEntityTable.id),
        theme: text('theme', { enum: convertEnumToDrizzleEnum(ThemeEnum) })
            .notNull()
            .default(ThemeEnum.SYSTEM)
            .$type<ThemeEnum>(),
        activeThemeKey: text('active_theme_key', { enum: convertEnumToDrizzleEnum(ThemePresetEnum) })
            .notNull()
            .default(ThemePresetEnum.DEFAULT_SYSTEM)
            .$type<ThemePresetEnum>(),
        activeCustomThemeId: int('active_custom_theme_id', { mode: 'number' }).references(() => UiThemeEntityTable.id, {
            onDelete: 'set null'
        }),
        isPinEnabled: int('is_pin_enabled', { mode: 'boolean' }).notNull().default(false),
        isBiometricEnabled: int('is_biometric_enabled', { mode: 'boolean' }).notNull().default(false),
        showCents: int('show_cents', { mode: 'boolean' }).notNull().default(true),
        isVibrationEnabled: int('is_vibration_enabled', { mode: 'boolean' }).notNull().default(true),
        isScreenshotProtectionEnabled: int('is_screenshot_protection_enabled', { mode: 'boolean' }).notNull().default(false),
        applyMccDefaultCategory: int('apply_mcc_default_category', { mode: 'boolean' }).notNull().default(true),
        isBudgetWidgetEnabled: int('is_budget_widget_enabled', { mode: 'boolean' }).notNull().default(true),
        isBudgetPushEnabled: int('is_budget_push_enabled', { mode: 'boolean' }).notNull().default(false),
        isOnboardingCompleted: int('is_onboarding_completed', { mode: 'boolean' }).notNull().default(false),
        onboardingStep: int('onboarding_step', { mode: 'number' }).notNull().default(0),
        isAiEnabled: int('is_ai_enabled', { mode: 'boolean' }).notNull().default(false),
        isAiVoiceInputEnabled: int('is_ai_voice_input_enabled', { mode: 'boolean' }).notNull().default(false),
        isAiSuggestionsEnabled: int('is_ai_suggestions_enabled', { mode: 'boolean' }).notNull().default(false),
        isAiTranslationsEnabled: int('is_ai_translations_enabled', { mode: 'boolean' }).notNull().default(false),
        isAiChatEnabled: int('is_ai_chat_enabled', { mode: 'boolean' }).notNull().default(false),
        aiLanguageModel: text('ai_language_model', { enum: convertEnumToDrizzleEnum(AiLanguageModelEnum) })
            .notNull()
            .default(AiLanguageModelEnum.QWEN_1_7B)
            .$type<AiLanguageModelEnum>(),
        isAiWifiOnly: int('is_ai_wifi_only', { mode: 'boolean' }).notNull().default(true),
        isRunwayPillEnabled: int('is_runway_pill_enabled', { mode: 'boolean' }).notNull().default(true),
        isRunwayCryptoIncluded: int('is_runway_crypto_included', { mode: 'boolean' }).notNull().default(false),
        lastBackupAt: int('last_backup_at', { mode: 'timestamp' }),
        isAiNoteHintShown: int('is_ai_note_hint_shown', { mode: 'boolean' }).notNull().default(false),
        cloudBackupEnabled: int('cloud_backup_enabled', { mode: 'boolean' }).notNull().default(true),
        lastCloudBackupRowCount: int('last_cloud_backup_row_count'),
        lastCloudBackupAt: int('last_cloud_backup_at', { mode: 'timestamp' }),
        cloudSyncEnabled: int('cloud_sync_enabled', { mode: 'boolean' }).notNull().default(true),
        lineageId: text('lineage_id'),
        cloudUserRecordName: text('cloud_user_record_name'),
        householdShareEverything: int('household_share_everything', { mode: 'boolean' }).notNull().default(false),
        cryptoStrictValuationVersion: int('crypto_strict_valuation_version', { mode: 'number' }).notNull().default(0),
        yieldTagRepairVersion: int('yield_tag_repair_version', { mode: 'number' }).notNull().default(0)
    })
);
