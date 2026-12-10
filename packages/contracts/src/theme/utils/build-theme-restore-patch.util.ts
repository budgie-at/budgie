import type { ThemePalettePatchInterface } from '../interface/theme-palette-patch.interface';
import type { ThemePaletteInterface } from '../interface/theme-palette.interface';

export const buildThemeRestorePatch = (current: ThemePaletteInterface, target: ThemePaletteInterface): ThemePalettePatchInterface => ({
    roles: target.roles,
    overrides: {
        ...Object.fromEntries(Object.keys(current.overrides).map(key => [key, null])),
        ...target.overrides
    },
    scales: target.scales
});
