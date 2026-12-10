import { ColorRoleEnum, contrastRatio } from '@budgie/contracts';

import type { ThemePaletteInterface } from '@budgie/contracts';

const AA_TEXT_RATIO = 4.5;
const AA_CHECKED_ROLES: ReadonlySet<ColorRoleEnum> = new Set([ColorRoleEnum.TEXT, ColorRoleEnum.TEXT_SECONDARY]);

export const findContrastShortfall = (role: ColorRoleEnum, roles: ThemePaletteInterface['roles']): number | null => {
    if (!AA_CHECKED_ROLES.has(role)) {
        return null;
    }

    const ratio = contrastRatio(roles[role], roles[ColorRoleEnum.BACKGROUND]);

    return ratio < AA_TEXT_RATIO ? ratio : null;
};
