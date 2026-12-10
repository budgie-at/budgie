import { ThemeModeEnum } from '../enum/theme-mode.enum';
import { ThemePresetEnum } from '../enum/theme-preset.enum';

import { DEFAULT_DARK_PALETTE } from './default-dark-palette.constant';
import { DEFAULT_LIGHT_PALETTE } from './default-light-palette.constant';
import { GRAPHITE_PALETTE } from './graphite-palette.constant';
import { HIGH_CONTRAST_PALETTE } from './high-contrast-palette.constant';
import { MIDNIGHT_PALETTE } from './midnight-palette.constant';
import { MINT_PALETTE } from './mint-palette.constant';
import { MONO_PALETTE } from './mono-palette.constant';
import { SAND_PALETTE } from './sand-palette.constant';

import type { ThemePresetType } from '../type/theme-preset.type';

export const THEME_PRESETS: Readonly<Record<ThemePresetEnum, ThemePresetType>> = {
    [ThemePresetEnum.DEFAULT_SYSTEM]: { light: DEFAULT_LIGHT_PALETTE, dark: DEFAULT_DARK_PALETTE },
    [ThemePresetEnum.DEFAULT_LIGHT]: { mode: ThemeModeEnum.LIGHT, palette: DEFAULT_LIGHT_PALETTE },
    [ThemePresetEnum.DEFAULT_DARK]: { mode: ThemeModeEnum.DARK, palette: DEFAULT_DARK_PALETTE },
    [ThemePresetEnum.SAND]: { mode: ThemeModeEnum.LIGHT, palette: SAND_PALETTE },
    [ThemePresetEnum.MINT]: { mode: ThemeModeEnum.LIGHT, palette: MINT_PALETTE },
    [ThemePresetEnum.HIGH_CONTRAST]: { mode: ThemeModeEnum.LIGHT, palette: HIGH_CONTRAST_PALETTE },
    [ThemePresetEnum.MONO]: { mode: ThemeModeEnum.LIGHT, palette: MONO_PALETTE },
    [ThemePresetEnum.MIDNIGHT]: { mode: ThemeModeEnum.DARK, palette: MIDNIGHT_PALETTE },
    [ThemePresetEnum.GRAPHITE]: { mode: ThemeModeEnum.DARK, palette: GRAPHITE_PALETTE }
};
