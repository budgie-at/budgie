import { DEFAULT_LIGHT_PALETTE, ThemeModeEnum, ThemePresetEnum, resolveThemeColors } from '@budgie/contracts';
import { createContext } from 'react';

import { emptyFn } from '@rnw-community/shared';

import type { ThemeEditorContextInterface } from '../interface/theme-editor-context.interface';

const DEFAULT_THEME_EDITOR_CONTEXT: ThemeEditorContextInterface = {
    source: {
        mode: ThemeModeEnum.LIGHT,
        basePresetKey: ThemePresetEnum.DEFAULT_SYSTEM,
        customThemeId: null,
        palette: DEFAULT_LIGHT_PALETTE,
        basePalette: DEFAULT_LIGHT_PALETTE
    },
    palette: DEFAULT_LIGHT_PALETTE,
    colors: resolveThemeColors(DEFAULT_LIGHT_PALETTE),
    variables: {},
    swatches: [],
    preview: emptyFn,
    commit: emptyFn,
    resetToBase: emptyFn
};

export const ThemeEditorContext = createContext(DEFAULT_THEME_EDITOR_CONTEXT);
