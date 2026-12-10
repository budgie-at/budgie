import { ThemeModeEnum } from '../enum/theme-mode.enum';
import { ThemePresetEnum } from '../enum/theme-preset.enum';

import { DEFAULT_DARK_PALETTE } from './default-dark-palette.constant';
import { DEFAULT_LIGHT_PALETTE } from './default-light-palette.constant';

import type { ThemeSystemPresetInterface } from '../interface/theme-system-preset.interface';
import type { ThemePresetType } from '../type/theme-preset.type';

export const DEFAULT_SYSTEM_PRESET: ThemeSystemPresetInterface = { light: DEFAULT_LIGHT_PALETTE, dark: DEFAULT_DARK_PALETTE };

export const THEME_PRESETS: Readonly<Partial<Record<ThemePresetEnum, ThemePresetType>>> = {
    [ThemePresetEnum.DEFAULT_SYSTEM]: DEFAULT_SYSTEM_PRESET,
    [ThemePresetEnum.DEFAULT_LIGHT]: { mode: ThemeModeEnum.LIGHT, palette: DEFAULT_LIGHT_PALETTE },
    [ThemePresetEnum.DEFAULT_DARK]: { mode: ThemeModeEnum.DARK, palette: DEFAULT_DARK_PALETTE }
};
