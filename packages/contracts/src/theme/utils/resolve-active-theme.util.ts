import { isDefined } from '@rnw-community/shared';

import { DEFAULT_SYSTEM_PRESET, THEME_PRESETS } from '../constant/theme-presets.constant';
import { ThemeModeEnum } from '../enum/theme-mode.enum';
import { isThemeSystemPreset } from '../type-guard/is-theme-system-preset.type-guard';

import { decodeStoredPalette } from './decode-stored-palette.util';
import { resolveThemeColors } from './resolve-theme-colors.util';
import { resolveThemeScales } from './resolve-theme-scales.util';

import type { SettingsEntityInterface } from '../../settings/entity/settings-entity.interface';
import type { UiThemeEntityInterface } from '../../ui-theme/entity/ui-theme-entity.interface';
import type { ResolvedThemeInterface } from '../interface/resolved-theme.interface';
import type { ThemePaletteInterface } from '../interface/theme-palette.interface';

const buildVariables = (palette: ThemePaletteInterface): Readonly<Record<string, string>> => ({
    ...resolveThemeColors(palette),
    ...resolveThemeScales(palette.scales)
});

const resolveSingleMode = (mode: ThemeModeEnum, palette: ThemePaletteInterface): ResolvedThemeInterface =>
    mode === ThemeModeEnum.LIGHT
        ? { uniwindTheme: 'light', light: buildVariables(palette), dark: null }
        : { uniwindTheme: 'dark', light: null, dark: buildVariables(palette) };

export const resolveActiveTheme = (
    settings: Pick<SettingsEntityInterface, 'activeThemeKey' | 'activeCustomThemeId'>,
    customTheme: Pick<UiThemeEntityInterface, 'id' | 'basePresetKey' | 'mode' | 'palette'> | null
): ResolvedThemeInterface => {
    if (isDefined(customTheme) && customTheme.id === settings.activeCustomThemeId) {
        return resolveSingleMode(customTheme.mode, decodeStoredPalette(customTheme.palette, customTheme.basePresetKey, customTheme.mode));
    }

    const preset = THEME_PRESETS[settings.activeThemeKey] ?? DEFAULT_SYSTEM_PRESET;

    if (isThemeSystemPreset(preset)) {
        return { uniwindTheme: 'system', light: buildVariables(preset.light), dark: buildVariables(preset.dark) };
    }

    return resolveSingleMode(preset.mode, preset.palette);
};
