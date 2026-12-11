import type { ThemeModeEnum, ThemePaletteInterface, ThemePresetEnum } from '@budgie/contracts';

export interface ThemeEditorSourceInterface {
    readonly mode: ThemeModeEnum;
    readonly basePresetKey: ThemePresetEnum;
    readonly customThemeId: number | null;
    readonly palette: ThemePaletteInterface;
    readonly basePalette: ThemePaletteInterface;
}
