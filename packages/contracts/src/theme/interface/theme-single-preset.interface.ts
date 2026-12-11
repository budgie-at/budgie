import type { ThemeModeEnum } from '../enum/theme-mode.enum';
import type { ThemePaletteInterface } from './theme-palette.interface';

export interface ThemeSinglePresetInterface {
    readonly mode: ThemeModeEnum;
    readonly palette: ThemePaletteInterface;
}
