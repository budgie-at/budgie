import { ColorRoleEnum } from '../enum/color-role.enum';
import { rgb } from '../utils/rgb.util';

import { DEFAULT_THEME_SCALES } from './default-theme-scales.constant';

import type { ThemePaletteInterface } from '../interface/theme-palette.interface';

export const GRAPHITE_PALETTE: ThemePaletteInterface = {
    roles: {
        [ColorRoleEnum.TEXT]: rgb(240, 240, 242),
        [ColorRoleEnum.TEXT_SECONDARY]: rgb(162, 164, 172),
        [ColorRoleEnum.BACKGROUND]: rgb(30, 31, 34),
        [ColorRoleEnum.GROUPED_BACKGROUND]: rgb(22, 23, 25),
        [ColorRoleEnum.ELEVATED_SURFACE]: rgb(44, 45, 49),
        [ColorRoleEnum.SEPARATOR]: rgb(66, 67, 72),
        [ColorRoleEnum.BORDER]: rgb(48, 49, 54),
        [ColorRoleEnum.FILL]: rgb(150, 152, 165, 0.2),
        [ColorRoleEnum.ACCENT]: rgb(245, 166, 35),
        [ColorRoleEnum.POSITIVE]: rgb(90, 210, 140),
        [ColorRoleEnum.NEGATIVE]: rgb(255, 105, 97),
        [ColorRoleEnum.WARNING]: rgb(240, 196, 60),
        [ColorRoleEnum.ORANGE]: rgb(255, 138, 76),
        [ColorRoleEnum.CYAN]: rgb(94, 200, 220),
        [ColorRoleEnum.VIOLET]: rgb(176, 152, 240),
        [ColorRoleEnum.PINK]: rgb(240, 120, 170),
        [ColorRoleEnum.CHART_1]: rgb(245, 166, 35),
        [ColorRoleEnum.CHART_2]: rgb(94, 200, 220),
        [ColorRoleEnum.CHART_3]: rgb(90, 210, 140),
        [ColorRoleEnum.CHART_4]: rgb(176, 152, 240),
        [ColorRoleEnum.CHART_5]: rgb(240, 120, 170),
        [ColorRoleEnum.CHART_6]: rgb(255, 105, 97)
    },
    overrides: {},
    scales: DEFAULT_THEME_SCALES
};
