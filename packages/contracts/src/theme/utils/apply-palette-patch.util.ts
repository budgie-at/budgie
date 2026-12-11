import { isDefined } from '@rnw-community/shared';

import { clampThemeScales } from './clamp-theme-scales.util';

import type { ThemePalettePatchInterface } from '../interface/theme-palette-patch.interface';
import type { ThemePaletteInterface } from '../interface/theme-palette.interface';

export const applyPalettePatch = (palette: ThemePaletteInterface, patch: ThemePalettePatchInterface): ThemePaletteInterface => ({
    roles: {
        ...palette.roles,
        ...Object.fromEntries(Object.entries(patch.roles ?? {}).filter(([, color]) => isDefined(color)))
    },
    overrides: Object.fromEntries(
        Object.entries({ ...palette.overrides, ...patch.overrides }).flatMap(([name, color]) =>
            isDefined(color) ? [[name, color] as const] : []
        )
    ),
    scales: clampThemeScales({
        ...palette.scales,
        ...Object.fromEntries(Object.entries(patch.scales ?? {}).filter(([, value]) => isDefined(value)))
    })
});
