import type { ThemeSelectionType } from '../../ui-theme/type/theme-selection.type';
import type { ThemePaletteInterface } from './theme-palette.interface';

export interface ThemeUndoInterface {
    readonly previousSelection: ThemeSelectionType;
    readonly previousPalette: ThemePaletteInterface;
    readonly createdCustomThemeIds: readonly number[];
    readonly appliedSelection: ThemeSelectionType;
    readonly appliedPalette: ThemePaletteInterface;
}
