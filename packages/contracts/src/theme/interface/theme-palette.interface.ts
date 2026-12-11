import type { ColorRoleEnum } from '../enum/color-role.enum';
import type { RgbaColorInterface } from './rgba-color.interface';
import type { ThemeScalesInterface } from './theme-scales.interface';

export interface ThemePaletteInterface {
    readonly roles: Readonly<Record<ColorRoleEnum, RgbaColorInterface>>;
    readonly overrides: Readonly<Partial<Record<string, RgbaColorInterface>>>;
    readonly scales: ThemeScalesInterface;
}
