import type { ThemeSelectionType } from '../../ui-theme/type/theme-selection.type';
import type { ThemeModeEnum } from '../enum/theme-mode.enum';
import type { ThemePaletteInterface } from './theme-palette.interface';

export interface ActiveThemeInterface {
    readonly selection: ThemeSelectionType;
    readonly name: string;
    readonly mode: ThemeModeEnum;
    readonly palette: ThemePaletteInterface;
}
