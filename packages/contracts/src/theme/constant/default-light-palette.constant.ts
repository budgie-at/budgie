import { ColorRoleEnum } from '../enum/color-role.enum';

import type { ThemePaletteInterface } from '../interface/theme-palette.interface';

export const DEFAULT_LIGHT_PALETTE: ThemePaletteInterface = {
    roles: {
        [ColorRoleEnum.TEXT]: { red: 0, green: 0, blue: 0, alpha: 1 },
        [ColorRoleEnum.TEXT_SECONDARY]: { red: 106, green: 106, blue: 112, alpha: 1 },
        [ColorRoleEnum.BACKGROUND]: { red: 255, green: 255, blue: 255, alpha: 1 },
        [ColorRoleEnum.GROUPED_BACKGROUND]: { red: 242, green: 242, blue: 247, alpha: 1 },
        [ColorRoleEnum.ELEVATED_SURFACE]: { red: 255, green: 255, blue: 255, alpha: 1 },
        [ColorRoleEnum.SEPARATOR]: { red: 60, green: 60, blue: 67, alpha: 0.29 },
        [ColorRoleEnum.BORDER]: { red: 229, green: 229, blue: 229, alpha: 1 },
        [ColorRoleEnum.FILL]: { red: 118, green: 118, blue: 128, alpha: 0.12 },
        [ColorRoleEnum.ACCENT]: { red: 43, green: 127, blue: 255, alpha: 1 },
        [ColorRoleEnum.POSITIVE]: { red: 16, green: 185, blue: 129, alpha: 1 },
        [ColorRoleEnum.NEGATIVE]: { red: 239, green: 68, blue: 68, alpha: 1 },
        [ColorRoleEnum.WARNING]: { red: 240, green: 177, blue: 0, alpha: 1 },
        [ColorRoleEnum.ORANGE]: { red: 255, green: 105, blue: 0, alpha: 1 },
        [ColorRoleEnum.CYAN]: { red: 8, green: 116, blue: 146, alpha: 1 },
        [ColorRoleEnum.VIOLET]: { red: 109, green: 40, blue: 217, alpha: 1 },
        [ColorRoleEnum.PINK]: { red: 246, green: 51, blue: 154, alpha: 1 },
        [ColorRoleEnum.CHART_1]: { red: 31, green: 107, blue: 199, alpha: 1 },
        [ColorRoleEnum.CHART_2]: { red: 209, green: 83, blue: 28, alpha: 1 },
        [ColorRoleEnum.CHART_3]: { red: 11, green: 135, blue: 166, alpha: 1 },
        [ColorRoleEnum.CHART_4]: { red: 179, green: 116, blue: 0, alpha: 1 },
        [ColorRoleEnum.CHART_5]: { red: 200, green: 72, blue: 127, alpha: 1 },
        [ColorRoleEnum.CHART_6]: { red: 90, green: 69, blue: 207, alpha: 1 }
    },
    overrides: {}
};
