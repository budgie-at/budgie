import { ColorRoleEnum } from '../enum/color-role.enum';

import type { ThemePaletteInterface } from '../interface/theme-palette.interface';

export const DEFAULT_DARK_PALETTE: ThemePaletteInterface = {
    roles: {
        [ColorRoleEnum.TEXT]: { red: 255, green: 255, blue: 255, alpha: 1 },
        [ColorRoleEnum.TEXT_SECONDARY]: { red: 152, green: 152, blue: 159, alpha: 1 },
        [ColorRoleEnum.BACKGROUND]: { red: 0, green: 0, blue: 0, alpha: 1 },
        [ColorRoleEnum.GROUPED_BACKGROUND]: { red: 0, green: 0, blue: 0, alpha: 1 },
        [ColorRoleEnum.ELEVATED_SURFACE]: { red: 28, green: 28, blue: 30, alpha: 1 },
        [ColorRoleEnum.SEPARATOR]: { red: 56, green: 56, blue: 58, alpha: 1 },
        [ColorRoleEnum.BORDER]: { red: 34, green: 34, blue: 34, alpha: 1 },
        [ColorRoleEnum.FILL]: { red: 118, green: 118, blue: 128, alpha: 0.24 },
        [ColorRoleEnum.ACCENT]: { red: 43, green: 127, blue: 255, alpha: 1 },
        [ColorRoleEnum.POSITIVE]: { red: 0, green: 255, blue: 136, alpha: 1 },
        [ColorRoleEnum.NEGATIVE]: { red: 255, green: 68, blue: 68, alpha: 1 },
        [ColorRoleEnum.WARNING]: { red: 240, green: 177, blue: 0, alpha: 1 },
        [ColorRoleEnum.ORANGE]: { red: 255, green: 105, blue: 0, alpha: 1 },
        [ColorRoleEnum.CYAN]: { red: 34, green: 211, blue: 238, alpha: 1 },
        [ColorRoleEnum.VIOLET]: { red: 167, green: 139, blue: 250, alpha: 1 },
        [ColorRoleEnum.PINK]: { red: 246, green: 51, blue: 154, alpha: 1 },
        [ColorRoleEnum.CHART_1]: { red: 74, green: 149, blue: 238, alpha: 1 },
        [ColorRoleEnum.CHART_2]: { red: 239, green: 109, blue: 57, alpha: 1 },
        [ColorRoleEnum.CHART_3]: { red: 43, green: 179, blue: 214, alpha: 1 },
        [ColorRoleEnum.CHART_4]: { red: 224, green: 160, blue: 32, alpha: 1 },
        [ColorRoleEnum.CHART_5]: { red: 227, green: 103, blue: 154, alpha: 1 },
        [ColorRoleEnum.CHART_6]: { red: 157, green: 147, blue: 240, alpha: 1 }
    },
    overrides: {}
};
