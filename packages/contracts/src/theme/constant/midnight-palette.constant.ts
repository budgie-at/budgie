import { ColorRoleEnum } from '../enum/color-role.enum';
import { rgb } from '../utils/rgb.util';

import { DEFAULT_THEME_SCALES } from './default-theme-scales.constant';

import type { ThemePaletteInterface } from '../interface/theme-palette.interface';

export const MIDNIGHT_PALETTE: ThemePaletteInterface = {
    roles: {
        [ColorRoleEnum.TEXT]: rgb(232, 236, 248),
        [ColorRoleEnum.TEXT_SECONDARY]: rgb(150, 162, 190),
        [ColorRoleEnum.BACKGROUND]: rgb(11, 16, 32),
        [ColorRoleEnum.GROUPED_BACKGROUND]: rgb(7, 11, 24),
        [ColorRoleEnum.ELEVATED_SURFACE]: rgb(22, 30, 54),
        [ColorRoleEnum.SEPARATOR]: rgb(52, 64, 100),
        [ColorRoleEnum.BORDER]: rgb(32, 42, 72),
        [ColorRoleEnum.FILL]: rgb(120, 140, 210, 0.2),
        [ColorRoleEnum.ACCENT]: rgb(108, 140, 255),
        [ColorRoleEnum.POSITIVE]: rgb(52, 211, 153),
        [ColorRoleEnum.NEGATIVE]: rgb(255, 107, 129),
        [ColorRoleEnum.WARNING]: rgb(251, 191, 36),
        [ColorRoleEnum.ORANGE]: rgb(251, 146, 60),
        [ColorRoleEnum.CYAN]: rgb(56, 189, 248),
        [ColorRoleEnum.VIOLET]: rgb(167, 139, 250),
        [ColorRoleEnum.PINK]: rgb(244, 114, 182),
        [ColorRoleEnum.CHART_1]: rgb(108, 140, 255),
        [ColorRoleEnum.CHART_2]: rgb(251, 146, 60),
        [ColorRoleEnum.CHART_3]: rgb(56, 189, 248),
        [ColorRoleEnum.CHART_4]: rgb(251, 191, 36),
        [ColorRoleEnum.CHART_5]: rgb(244, 114, 182),
        [ColorRoleEnum.CHART_6]: rgb(167, 139, 250)
    },
    overrides: {},
    scales: DEFAULT_THEME_SCALES
};
