import { ColorRoleEnum } from '../enum/color-role.enum';
import { rgb } from '../utils/rgb.util';

import { DEFAULT_THEME_SCALES } from './default-theme-scales.constant';

import type { ThemePaletteInterface } from '../interface/theme-palette.interface';

export const MONO_PALETTE: ThemePaletteInterface = {
    roles: {
        [ColorRoleEnum.TEXT]: rgb(20, 20, 20),
        [ColorRoleEnum.TEXT_SECONDARY]: rgb(96, 96, 96),
        [ColorRoleEnum.BACKGROUND]: rgb(250, 250, 250),
        [ColorRoleEnum.GROUPED_BACKGROUND]: rgb(238, 238, 238),
        [ColorRoleEnum.ELEVATED_SURFACE]: rgb(255, 255, 255),
        [ColorRoleEnum.SEPARATOR]: rgb(0, 0, 0, 0.2),
        [ColorRoleEnum.BORDER]: rgb(220, 220, 220),
        [ColorRoleEnum.FILL]: rgb(0, 0, 0, 0.07),
        [ColorRoleEnum.ACCENT]: rgb(24, 24, 24),
        [ColorRoleEnum.POSITIVE]: rgb(95, 95, 95),
        [ColorRoleEnum.NEGATIVE]: rgb(35, 35, 35),
        [ColorRoleEnum.WARNING]: rgb(120, 120, 120),
        [ColorRoleEnum.ORANGE]: rgb(80, 80, 80),
        [ColorRoleEnum.CYAN]: rgb(110, 110, 110),
        [ColorRoleEnum.VIOLET]: rgb(60, 60, 60),
        [ColorRoleEnum.PINK]: rgb(135, 135, 135),
        [ColorRoleEnum.CHART_1]: rgb(24, 24, 24),
        [ColorRoleEnum.CHART_2]: rgb(64, 64, 64),
        [ColorRoleEnum.CHART_3]: rgb(100, 100, 100),
        [ColorRoleEnum.CHART_4]: rgb(136, 136, 136),
        [ColorRoleEnum.CHART_5]: rgb(168, 168, 168),
        [ColorRoleEnum.CHART_6]: rgb(190, 190, 190)
    },
    overrides: {},
    scales: DEFAULT_THEME_SCALES
};
