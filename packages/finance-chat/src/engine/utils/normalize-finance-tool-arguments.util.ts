import { SpendingKindEnum, ThemePresetEnum } from '@budgie/contracts';

import { isDefined, isNotEmptyString, isNumber, isString } from '@rnw-community/shared';

import { FinanceGroupByEnum } from '../../tool/enum/finance-group-by.enum';
import { ThemeDensityLevelEnum } from '../../tool/enum/theme-density-level.enum';
import { ThemeRadiusLevelEnum } from '../../tool/enum/theme-radius-level.enum';
import { ThemeTextSizeLevelEnum } from '../../tool/enum/theme-text-size-level.enum';
import { FinanceChatToolEnum } from '../enum/finance-chat-tool.enum';
import { FinancePeriodEnum } from '../enum/finance-period.enum';
import { isPlainRecord } from '../type-guard/is-plain-record.type-guard';

const TOKEN_SEPARATOR_PATTERN = /[\s-]+/gu;
const ZERO_ARG_TOOLS = new Set<FinanceChatToolEnum>([
    FinanceChatToolEnum.RECURRING_CHARGES,
    FinanceChatToolEnum.ACCOUNT_BALANCES,
    FinanceChatToolEnum.NET_WORTH_AND_RUNWAY,
    FinanceChatToolEnum.DESCRIBE_THEME
]);
const FILTER_ALIASES = ['category', 'tag', 'account', 'merchant', 'shop', 'name', 'keyword', 'search', 'query'] as const;
const QUERY_ALIASES = ['filter', 'merchant', 'shop', 'name', 'keyword', 'search', 'title'] as const;
const BUDGET_ALIASES = ['name', 'filter', 'category'] as const;
const PERIOD_SYNONYMS: Readonly<Record<string, FinancePeriodEnum>> = {
    MONTH: FinancePeriodEnum.THIS_MONTH,
    CURRENT_MONTH: FinancePeriodEnum.THIS_MONTH,
    PREVIOUS_MONTH: FinancePeriodEnum.LAST_MONTH,
    PREV_MONTH: FinancePeriodEnum.LAST_MONTH,
    WEEK: FinancePeriodEnum.THIS_WEEK,
    CURRENT_WEEK: FinancePeriodEnum.THIS_WEEK,
    PREVIOUS_WEEK: FinancePeriodEnum.LAST_WEEK,
    PREV_WEEK: FinancePeriodEnum.LAST_WEEK,
    QUARTER: FinancePeriodEnum.THIS_QUARTER,
    CURRENT_QUARTER: FinancePeriodEnum.THIS_QUARTER,
    PREVIOUS_QUARTER: FinancePeriodEnum.LAST_QUARTER,
    PREV_QUARTER: FinancePeriodEnum.LAST_QUARTER,
    YEAR: FinancePeriodEnum.THIS_YEAR,
    CURRENT_YEAR: FinancePeriodEnum.THIS_YEAR,
    PREVIOUS_YEAR: FinancePeriodEnum.LAST_YEAR,
    PREV_YEAR: FinancePeriodEnum.LAST_YEAR
};
const GROUP_BY_SYNONYMS: Readonly<Record<string, FinanceGroupByEnum>> = {
    CATEGORIES: FinanceGroupByEnum.CATEGORY,
    MERCHANTS: FinanceGroupByEnum.MERCHANT,
    SHOP: FinanceGroupByEnum.MERCHANT,
    SHOPS: FinanceGroupByEnum.MERCHANT,
    ACCOUNTS: FinanceGroupByEnum.ACCOUNT,
    TAGS: FinanceGroupByEnum.TAG
};
const KIND_SYNONYMS: Readonly<Record<string, SpendingKindEnum>> = {
    SPENDING: SpendingKindEnum.EXPENSE,
    EXPENSES: SpendingKindEnum.EXPENSE,
    EARNINGS: SpendingKindEnum.INCOME,
    REVENUE: SpendingKindEnum.INCOME
};
const THEME_PRESET_ALIASES = ['theme', 'theme_name', 'themeName', 'name'] as const;
const THEME_ACCENT_ALIASES = [
    'color',
    'colour',
    'accent_color',
    'accentColor',
    'primary_color',
    'primaryColor',
    'main_color',
    'theme_color'
] as const;
const THEME_BACKGROUND_ALIASES = ['background_color', 'backgroundColor', 'bg'] as const;
const THEME_TEXT_ALIASES = ['text_color', 'textColor', 'font_color'] as const;
const THEME_RADIUS_ALIASES = ['corners', 'corner_radius', 'cornerRadius', 'roundness'] as const;
const THEME_DENSITY_ALIASES = ['spacing', 'padding'] as const;
const THEME_TEXT_SIZE_ALIASES = ['text_size', 'font_size', 'fontSize'] as const;
const PRESET_SYNONYMS: Readonly<Record<string, ThemePresetEnum>> = {
    DARK: ThemePresetEnum.DEFAULT_DARK,
    DARK_MODE: ThemePresetEnum.DEFAULT_DARK,
    LIGHT: ThemePresetEnum.DEFAULT_LIGHT,
    LIGHT_MODE: ThemePresetEnum.DEFAULT_LIGHT,
    SYSTEM: ThemePresetEnum.DEFAULT_SYSTEM,
    DEFAULT: ThemePresetEnum.DEFAULT_SYSTEM,
    AUTO: ThemePresetEnum.DEFAULT_SYSTEM,
    MONOCHROME: ThemePresetEnum.MONO,
    BLACK_AND_WHITE: ThemePresetEnum.MONO,
    CONTRAST: ThemePresetEnum.HIGH_CONTRAST
};
const RADIUS_SYNONYMS: Readonly<Record<string, ThemeRadiusLevelEnum>> = {
    SQUARE: ThemeRadiusLevelEnum.SHARP,
    SQUARED: ThemeRadiusLevelEnum.SHARP,
    ANGULAR: ThemeRadiusLevelEnum.SHARP,
    ROUNDED: ThemeRadiusLevelEnum.ROUND,
    ROUNDER: ThemeRadiusLevelEnum.ROUND,
    CIRCULAR: ThemeRadiusLevelEnum.ROUND,
    NORMAL: ThemeRadiusLevelEnum.DEFAULT,
    STANDARD: ThemeRadiusLevelEnum.DEFAULT,
    MEDIUM: ThemeRadiusLevelEnum.DEFAULT,
    RESET: ThemeRadiusLevelEnum.DEFAULT
};
const DENSITY_SYNONYMS: Readonly<Record<string, ThemeDensityLevelEnum>> = {
    TIGHT: ThemeDensityLevelEnum.COMPACT,
    TIGHTER: ThemeDensityLevelEnum.COMPACT,
    DENSE: ThemeDensityLevelEnum.COMPACT,
    SMALL: ThemeDensityLevelEnum.COMPACT,
    SPACIOUS: ThemeDensityLevelEnum.COMFORTABLE,
    ROOMY: ThemeDensityLevelEnum.COMFORTABLE,
    LOOSE: ThemeDensityLevelEnum.COMFORTABLE,
    AIRY: ThemeDensityLevelEnum.COMFORTABLE,
    RELAXED: ThemeDensityLevelEnum.COMFORTABLE,
    LARGE: ThemeDensityLevelEnum.COMFORTABLE,
    BIG: ThemeDensityLevelEnum.COMFORTABLE,
    NORMAL: ThemeDensityLevelEnum.DEFAULT,
    STANDARD: ThemeDensityLevelEnum.DEFAULT,
    MEDIUM: ThemeDensityLevelEnum.DEFAULT,
    RESET: ThemeDensityLevelEnum.DEFAULT
};
const TEXT_SIZE_SYNONYMS: Readonly<Record<string, ThemeTextSizeLevelEnum>> = {
    SMALLER: ThemeTextSizeLevelEnum.SMALL,
    TINY: ThemeTextSizeLevelEnum.SMALL,
    LARGER: ThemeTextSizeLevelEnum.LARGE,
    BIG: ThemeTextSizeLevelEnum.LARGE,
    BIGGER: ThemeTextSizeLevelEnum.LARGE,
    HUGE: ThemeTextSizeLevelEnum.LARGE,
    NORMAL: ThemeTextSizeLevelEnum.DEFAULT,
    STANDARD: ThemeTextSizeLevelEnum.DEFAULT,
    MEDIUM: ThemeTextSizeLevelEnum.DEFAULT,
    RESET: ThemeTextSizeLevelEnum.DEFAULT
};
const MAX_DAYS = 366;
const MAX_TRANSACTION_LIMIT = 8;

const normalizeToken = (value: string): string => value.trim().toUpperCase().replaceAll(TOKEN_SEPARATOR_PATTERN, '_');

const toFiniteNumber = (value: unknown): number => {
    if (isNumber(value)) {
        return value;
    }

    if (isString(value)) {
        return Number(value.trim());
    }

    return Number.NaN;
};

const parseClampedInt = (value: unknown, min: number, max: number): unknown => {
    const numeric = toFiniteNumber(value);

    if (!Number.isFinite(numeric)) {
        return value;
    }

    return Math.min(max, Math.max(min, Math.round(numeric)));
};

const normalizePeriodValue = (value: unknown): unknown => {
    if (isString(value)) {
        const token = normalizeToken(value);

        return PERIOD_SYNONYMS[token] ?? token;
    }

    if (isPlainRecord(value)) {
        const normalized: Record<string, unknown> = { ...value };

        if (isString(normalized['period'])) {
            const token = normalizeToken(normalized['period']);

            normalized['period'] = PERIOD_SYNONYMS[token] ?? token;
        }

        if (isDefined(normalized['days'])) {
            normalized['days'] = parseClampedInt(normalized['days'], 1, MAX_DAYS);
        }

        return normalized;
    }

    return value;
};

const remapAlias = (entries: Map<string, unknown>, canonicalKey: string, aliases: readonly string[]): void => {
    if (entries.has(canonicalKey)) {
        return;
    }

    for (const alias of aliases) {
        if (entries.has(alias)) {
            entries.set(canonicalKey, entries.get(alias));
            entries.delete(alias);

            return;
        }
    }
};

const applyToolAliases = (entries: Map<string, unknown>, toolName: FinanceChatToolEnum): void => {
    if (toolName === FinanceChatToolEnum.SPENDING_SUMMARY) {
        remapAlias(entries, 'filter', FILTER_ALIASES);
        remapAlias(entries, 'groupBy', ['group_by']);
    } else if (toolName === FinanceChatToolEnum.COMPARE_PERIODS) {
        remapAlias(entries, 'filter', FILTER_ALIASES);
        remapAlias(entries, 'period', ['currentPeriod', 'current_period']);
        remapAlias(entries, 'previousPeriod', ['previous_period']);
    } else if (toolName === FinanceChatToolEnum.FIND_TRANSACTIONS) {
        remapAlias(entries, 'query', QUERY_ALIASES);
    } else if (toolName === FinanceChatToolEnum.BUDGET_STATUS) {
        remapAlias(entries, 'budget', BUDGET_ALIASES);
    } else if (toolName === FinanceChatToolEnum.UPDATE_THEME) {
        remapAlias(entries, 'preset', THEME_PRESET_ALIASES);
        remapAlias(entries, 'accent', THEME_ACCENT_ALIASES);
        remapAlias(entries, 'background', THEME_BACKGROUND_ALIASES);
        remapAlias(entries, 'text', THEME_TEXT_ALIASES);
        remapAlias(entries, 'radius', THEME_RADIUS_ALIASES);
        remapAlias(entries, 'density', THEME_DENSITY_ALIASES);
        remapAlias(entries, 'textSize', THEME_TEXT_SIZE_ALIASES);
    }
};

const applyToolDefaults = (entries: Map<string, unknown>, toolName: FinanceChatToolEnum): void => {
    if (toolName === FinanceChatToolEnum.SPENDING_SUMMARY || toolName === FinanceChatToolEnum.FIND_TRANSACTIONS) {
        if (!entries.has('period')) {
            entries.set('period', FinancePeriodEnum.THIS_MONTH);
        }
    } else if (toolName === FinanceChatToolEnum.COMPARE_PERIODS) {
        if (!entries.has('period')) {
            entries.set('period', FinancePeriodEnum.THIS_MONTH);
        }

        if (!entries.has('previousPeriod')) {
            entries.set('previousPeriod', FinancePeriodEnum.LAST_MONTH);
        }
    }
};

const normalizeEnumField = (entries: Map<string, unknown>, key: string, synonyms: Readonly<Record<string, string>>): void => {
    const value = entries.get(key);

    if (isString(value)) {
        const token = normalizeToken(value);

        entries.set(key, synonyms[token] ?? token);
    }
};

const normalizeKnownFields = (entries: Map<string, unknown>, toolName: FinanceChatToolEnum): void => {
    for (const periodKey of ['period', 'currentPeriod', 'previousPeriod']) {
        if (entries.has(periodKey)) {
            entries.set(periodKey, normalizePeriodValue(entries.get(periodKey)));
        }
    }

    normalizeEnumField(entries, 'groupBy', GROUP_BY_SYNONYMS);
    normalizeEnumField(entries, 'kind', KIND_SYNONYMS);
    normalizeEnumField(entries, 'preset', PRESET_SYNONYMS);
    normalizeEnumField(entries, 'radius', RADIUS_SYNONYMS);
    normalizeEnumField(entries, 'density', DENSITY_SYNONYMS);
    normalizeEnumField(entries, 'textSize', TEXT_SIZE_SYNONYMS);

    if (toolName === FinanceChatToolEnum.FIND_TRANSACTIONS && entries.has('limit')) {
        entries.set('limit', parseClampedInt(entries.get('limit'), 1, MAX_TRANSACTION_LIMIT));
    }
};

const collectCleanedEntries = (rawInput: Record<string, unknown>): Map<string, unknown> => {
    const entries = new Map<string, unknown>();

    for (const [key, value] of Object.entries(rawInput)) {
        if (isString(value)) {
            const trimmed = value.trim();

            if (isNotEmptyString(trimmed)) {
                entries.set(key, trimmed);
            }
        } else if (isDefined(value)) {
            entries.set(key, value);
        }
    }

    return entries;
};

export const normalizeFinanceToolArguments = (toolName: FinanceChatToolEnum, rawInput: unknown): unknown => {
    if (ZERO_ARG_TOOLS.has(toolName)) {
        return {};
    }

    if (!isPlainRecord(rawInput)) {
        return rawInput;
    }

    const entries = collectCleanedEntries(rawInput);

    applyToolAliases(entries, toolName);
    normalizeKnownFields(entries, toolName);
    applyToolDefaults(entries, toolName);

    return Object.fromEntries(entries);
};
