import { decodeStoredPalette, resolvePresetMode, resolvePresetPalette } from '@budgie/contracts';

import { isDefined } from '@rnw-community/shared';

import type { ThemeEditorSourceInterface } from '../interface/theme-editor-source.interface';
import type { ThemeModeEnum, ThemePresetEnum, UiThemeEntityInterface } from '@budgie/contracts';

export const resolveThemeEditorSource = (
    activeThemeKey: ThemePresetEnum,
    customTheme: Pick<UiThemeEntityInterface, 'id' | 'mode' | 'basePresetKey' | 'palette'> | null,
    currentMode: ThemeModeEnum
): ThemeEditorSourceInterface => {
    if (isDefined(customTheme)) {
        return {
            mode: customTheme.mode,
            basePresetKey: customTheme.basePresetKey,
            customThemeId: customTheme.id,
            palette: decodeStoredPalette(customTheme.palette, customTheme.basePresetKey, customTheme.mode),
            basePalette: resolvePresetPalette(customTheme.basePresetKey, customTheme.mode)
        };
    }

    const mode = resolvePresetMode(activeThemeKey, currentMode);
    const palette = resolvePresetPalette(activeThemeKey, mode);

    return { mode, basePresetKey: activeThemeKey, customThemeId: null, palette, basePalette: palette };
};
