import { DEFAULT_SYSTEM_PRESET, THEME_PRESETS } from '../constant/theme-presets.constant';
import { isThemeSystemPreset } from '../type-guard/is-theme-system-preset.type-guard';

import type { ThemeModeEnum } from '../enum/theme-mode.enum';
import type { ThemePresetEnum } from '../enum/theme-preset.enum';

export const resolvePresetMode = (presetKey: ThemePresetEnum, currentMode: ThemeModeEnum): ThemeModeEnum => {
    const preset = THEME_PRESETS[presetKey] ?? DEFAULT_SYSTEM_PRESET;

    return isThemeSystemPreset(preset) ? currentMode : preset.mode;
};
