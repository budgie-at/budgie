import { ColorRoleEnum } from '../enum/color-role.enum';
import { rgb } from '../utils/rgb.util';

import { DEFAULT_THEME_SCALES } from './default-theme-scales.constant';

import type { ThemePaletteInterface } from '../interface/theme-palette.interface';

export const HIGH_CONTRAST_PALETTE: ThemePaletteInterface = {
    roles: {
        [ColorRoleEnum.TEXT]: rgb(0, 0, 0),
        [ColorRoleEnum.TEXT_SECONDARY]: rgb(48, 48, 48),
        [ColorRoleEnum.BACKGROUND]: rgb(255, 255, 255),
        [ColorRoleEnum.GROUPED_BACKGROUND]: rgb(236, 236, 236),
        [ColorRoleEnum.ELEVATED_SURFACE]: rgb(255, 255, 255),
        [ColorRoleEnum.SEPARATOR]: rgb(0, 0, 0, 0.55),
        [ColorRoleEnum.BORDER]: rgb(60, 60, 60),
        [ColorRoleEnum.FILL]: rgb(0, 0, 0, 0.1),
        [ColorRoleEnum.ACCENT]: rgb(0, 60, 200),
        [ColorRoleEnum.POSITIVE]: rgb(0, 105, 45),
        [ColorRoleEnum.NEGATIVE]: rgb(185, 0, 0),
        [ColorRoleEnum.WARNING]: rgb(130, 85, 0),
        [ColorRoleEnum.ORANGE]: rgb(170, 70, 0),
        [ColorRoleEnum.CYAN]: rgb(0, 95, 115),
        [ColorRoleEnum.VIOLET]: rgb(85, 30, 175),
        [ColorRoleEnum.PINK]: rgb(170, 0, 95),
        [ColorRoleEnum.CHART_1]: rgb(0, 60, 200),
        [ColorRoleEnum.CHART_2]: rgb(170, 70, 0),
        [ColorRoleEnum.CHART_3]: rgb(0, 95, 115),
        [ColorRoleEnum.CHART_4]: rgb(130, 85, 0),
        [ColorRoleEnum.CHART_5]: rgb(170, 0, 95),
        [ColorRoleEnum.CHART_6]: rgb(85, 30, 175)
    },
    overrides: {},
    scales: DEFAULT_THEME_SCALES
};
