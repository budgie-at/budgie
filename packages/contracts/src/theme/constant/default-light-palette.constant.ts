import { ColorRoleEnum } from '../enum/color-role.enum';
import { rgb } from '../utils/rgb.util';

import { DEFAULT_THEME_SCALES } from './default-theme-scales.constant';

import type { ThemePaletteInterface } from '../interface/theme-palette.interface';

export const DEFAULT_LIGHT_PALETTE: ThemePaletteInterface = {
    roles: {
        [ColorRoleEnum.TEXT]: rgb(0, 0, 0),
        [ColorRoleEnum.TEXT_SECONDARY]: rgb(106, 106, 112),
        [ColorRoleEnum.BACKGROUND]: rgb(255, 255, 255),
        [ColorRoleEnum.GROUPED_BACKGROUND]: rgb(242, 242, 247),
        [ColorRoleEnum.ELEVATED_SURFACE]: rgb(255, 255, 255),
        [ColorRoleEnum.SEPARATOR]: rgb(60, 60, 67, 0.29),
        [ColorRoleEnum.BORDER]: rgb(229, 229, 229),
        [ColorRoleEnum.FILL]: rgb(118, 118, 128, 0.12),
        [ColorRoleEnum.ACCENT]: rgb(43, 127, 255),
        [ColorRoleEnum.POSITIVE]: rgb(16, 185, 129),
        [ColorRoleEnum.NEGATIVE]: rgb(239, 68, 68),
        [ColorRoleEnum.WARNING]: rgb(240, 177, 0),
        [ColorRoleEnum.ORANGE]: rgb(255, 105, 0),
        [ColorRoleEnum.CYAN]: rgb(8, 116, 146),
        [ColorRoleEnum.VIOLET]: rgb(109, 40, 217),
        [ColorRoleEnum.PINK]: rgb(246, 51, 154),
        [ColorRoleEnum.CHART_1]: rgb(31, 107, 199),
        [ColorRoleEnum.CHART_2]: rgb(209, 83, 28),
        [ColorRoleEnum.CHART_3]: rgb(11, 135, 166),
        [ColorRoleEnum.CHART_4]: rgb(179, 116, 0),
        [ColorRoleEnum.CHART_5]: rgb(200, 72, 127),
        [ColorRoleEnum.CHART_6]: rgb(90, 69, 207)
    },
    overrides: {},
    scales: DEFAULT_THEME_SCALES
};
