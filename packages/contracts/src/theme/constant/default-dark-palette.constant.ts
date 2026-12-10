import { ColorRoleEnum } from '../enum/color-role.enum';
import { rgb } from '../utils/rgb.util';

import { DEFAULT_THEME_SCALES } from './default-theme-scales.constant';

import type { ThemePaletteInterface } from '../interface/theme-palette.interface';

export const DEFAULT_DARK_PALETTE: ThemePaletteInterface = {
    roles: {
        [ColorRoleEnum.TEXT]: rgb(255, 255, 255),
        [ColorRoleEnum.TEXT_SECONDARY]: rgb(152, 152, 159),
        [ColorRoleEnum.BACKGROUND]: rgb(0, 0, 0),
        [ColorRoleEnum.GROUPED_BACKGROUND]: rgb(0, 0, 0),
        [ColorRoleEnum.ELEVATED_SURFACE]: rgb(28, 28, 30),
        [ColorRoleEnum.SEPARATOR]: rgb(56, 56, 58),
        [ColorRoleEnum.BORDER]: rgb(34, 34, 34),
        [ColorRoleEnum.FILL]: rgb(118, 118, 128, 0.24),
        [ColorRoleEnum.ACCENT]: rgb(43, 127, 255),
        [ColorRoleEnum.POSITIVE]: rgb(0, 255, 136),
        [ColorRoleEnum.NEGATIVE]: rgb(255, 68, 68),
        [ColorRoleEnum.WARNING]: rgb(240, 177, 0),
        [ColorRoleEnum.ORANGE]: rgb(255, 105, 0),
        [ColorRoleEnum.CYAN]: rgb(34, 211, 238),
        [ColorRoleEnum.VIOLET]: rgb(167, 139, 250),
        [ColorRoleEnum.PINK]: rgb(246, 51, 154),
        [ColorRoleEnum.CHART_1]: rgb(74, 149, 238),
        [ColorRoleEnum.CHART_2]: rgb(239, 109, 57),
        [ColorRoleEnum.CHART_3]: rgb(43, 179, 214),
        [ColorRoleEnum.CHART_4]: rgb(224, 160, 32),
        [ColorRoleEnum.CHART_5]: rgb(227, 103, 154),
        [ColorRoleEnum.CHART_6]: rgb(157, 147, 240)
    },
    overrides: {},
    scales: DEFAULT_THEME_SCALES
};
