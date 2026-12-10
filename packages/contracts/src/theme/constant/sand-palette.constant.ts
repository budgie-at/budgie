import { ColorRoleEnum } from '../enum/color-role.enum';
import { rgb } from '../utils/rgb.util';

import { DEFAULT_THEME_SCALES } from './default-theme-scales.constant';

import type { ThemePaletteInterface } from '../interface/theme-palette.interface';

export const SAND_PALETTE: ThemePaletteInterface = {
    roles: {
        [ColorRoleEnum.TEXT]: rgb(43, 37, 31),
        [ColorRoleEnum.TEXT_SECONDARY]: rgb(107, 94, 80),
        [ColorRoleEnum.BACKGROUND]: rgb(251, 247, 240),
        [ColorRoleEnum.GROUPED_BACKGROUND]: rgb(241, 233, 220),
        [ColorRoleEnum.ELEVATED_SURFACE]: rgb(255, 253, 249),
        [ColorRoleEnum.SEPARATOR]: rgb(74, 56, 36, 0.24),
        [ColorRoleEnum.BORDER]: rgb(226, 215, 196),
        [ColorRoleEnum.FILL]: rgb(120, 96, 60, 0.14),
        [ColorRoleEnum.ACCENT]: rgb(181, 80, 44),
        [ColorRoleEnum.POSITIVE]: rgb(63, 125, 88),
        [ColorRoleEnum.NEGATIVE]: rgb(192, 57, 43),
        [ColorRoleEnum.WARNING]: rgb(201, 138, 14),
        [ColorRoleEnum.ORANGE]: rgb(217, 106, 28),
        [ColorRoleEnum.CYAN]: rgb(38, 125, 140),
        [ColorRoleEnum.VIOLET]: rgb(116, 84, 150),
        [ColorRoleEnum.PINK]: rgb(196, 84, 120),
        [ColorRoleEnum.CHART_1]: rgb(160, 82, 45),
        [ColorRoleEnum.CHART_2]: rgb(58, 115, 128),
        [ColorRoleEnum.CHART_3]: rgb(186, 130, 28),
        [ColorRoleEnum.CHART_4]: rgb(112, 128, 66),
        [ColorRoleEnum.CHART_5]: rgb(160, 70, 100),
        [ColorRoleEnum.CHART_6]: rgb(98, 84, 140)
    },
    overrides: {},
    scales: DEFAULT_THEME_SCALES
};
