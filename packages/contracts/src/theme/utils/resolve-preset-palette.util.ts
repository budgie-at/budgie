import { DEFAULT_SYSTEM_PRESET, THEME_PRESETS } from '../constant/theme-presets.constant';
import { ThemeModeEnum } from '../enum/theme-mode.enum';
import { isThemeSystemPreset } from '../type-guard/is-theme-system-preset.type-guard';

import type { ThemePresetEnum } from '../enum/theme-preset.enum';
import type { ThemePaletteInterface } from '../interface/theme-palette.interface';

export const resolvePresetPalette = (presetKey: ThemePresetEnum, mode: ThemeModeEnum): ThemePaletteInterface => {
    const preset = THEME_PRESETS[presetKey] ?? DEFAULT_SYSTEM_PRESET;

    if (isThemeSystemPreset(preset)) {
        return mode === ThemeModeEnum.LIGHT ? preset.light : preset.dark;
    }

    return preset.palette;
};
