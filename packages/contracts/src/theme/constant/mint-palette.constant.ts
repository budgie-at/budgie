import { ColorRoleEnum } from '../enum/color-role.enum';
import { rgb } from '../utils/rgb.util';

import { DEFAULT_THEME_SCALES } from './default-theme-scales.constant';

import type { ThemePaletteInterface } from '../interface/theme-palette.interface';

export const MINT_PALETTE: ThemePaletteInterface = {
    roles: {
        [ColorRoleEnum.TEXT]: rgb(13, 38, 31),
        [ColorRoleEnum.TEXT_SECONDARY]: rgb(62, 98, 87),
        [ColorRoleEnum.BACKGROUND]: rgb(245, 251, 248),
        [ColorRoleEnum.GROUPED_BACKGROUND]: rgb(231, 244, 238),
        [ColorRoleEnum.ELEVATED_SURFACE]: rgb(255, 255, 255),
        [ColorRoleEnum.SEPARATOR]: rgb(20, 70, 55, 0.22),
        [ColorRoleEnum.BORDER]: rgb(210, 232, 223),
        [ColorRoleEnum.FILL]: rgb(40, 120, 95, 0.12),
        [ColorRoleEnum.ACCENT]: rgb(10, 150, 105),
        [ColorRoleEnum.POSITIVE]: rgb(22, 163, 74),
        [ColorRoleEnum.NEGATIVE]: rgb(220, 60, 70),
        [ColorRoleEnum.WARNING]: rgb(217, 160, 8),
        [ColorRoleEnum.ORANGE]: rgb(240, 120, 40),
        [ColorRoleEnum.CYAN]: rgb(8, 145, 178),
        [ColorRoleEnum.VIOLET]: rgb(124, 92, 220),
        [ColorRoleEnum.PINK]: rgb(226, 70, 140),
        [ColorRoleEnum.CHART_1]: rgb(10, 130, 92),
        [ColorRoleEnum.CHART_2]: rgb(8, 120, 170),
        [ColorRoleEnum.CHART_3]: rgb(204, 140, 10),
        [ColorRoleEnum.CHART_4]: rgb(214, 84, 60),
        [ColorRoleEnum.CHART_5]: rgb(110, 90, 200),
        [ColorRoleEnum.CHART_6]: rgb(190, 70, 120)
    },
    overrides: {},
    scales: DEFAULT_THEME_SCALES
};
