import type { ThemeSelectionType } from '../../ui-theme/type/theme-selection.type';
import type { ThemePaletteInterface } from './theme-palette.interface';

export interface ThemeUndoInterface {
    readonly previousSelection: ThemeSelectionType;
    readonly previousPalette: ThemePaletteInterface;
    readonly createdCustomThemeId: number | null;
}
