import { ColorRoleEnum } from '@budgie/contracts';

import { ColorRoleSectionEnum } from '../enum/color-role-section.enum';

export const COLOR_ROLE_SECTION_ROLES: Readonly<Record<ColorRoleSectionEnum, readonly ColorRoleEnum[]>> = {
    [ColorRoleSectionEnum.TEXT_AND_SURFACES]: [
        ColorRoleEnum.TEXT,
        ColorRoleEnum.TEXT_SECONDARY,
        ColorRoleEnum.BACKGROUND,
        ColorRoleEnum.GROUPED_BACKGROUND,
        ColorRoleEnum.ELEVATED_SURFACE,
        ColorRoleEnum.SEPARATOR,
        ColorRoleEnum.BORDER,
        ColorRoleEnum.FILL
    ],
    [ColorRoleSectionEnum.ACCENT_AND_STATUS]: [
        ColorRoleEnum.ACCENT,
        ColorRoleEnum.POSITIVE,
        ColorRoleEnum.NEGATIVE,
        ColorRoleEnum.WARNING,
        ColorRoleEnum.ORANGE
    ],
    [ColorRoleSectionEnum.CATEGORIES]: [ColorRoleEnum.CYAN, ColorRoleEnum.VIOLET, ColorRoleEnum.PINK],
    [ColorRoleSectionEnum.CHARTS]: [
        ColorRoleEnum.CHART_1,
        ColorRoleEnum.CHART_2,
        ColorRoleEnum.CHART_3,
        ColorRoleEnum.CHART_4,
        ColorRoleEnum.CHART_5,
        ColorRoleEnum.CHART_6
    ]
};
