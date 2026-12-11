import type { ThemePaletteInterface } from './theme-palette.interface';

export interface ThemeSystemPresetInterface {
    readonly light: ThemePaletteInterface;
    readonly dark: ThemePaletteInterface;
}
