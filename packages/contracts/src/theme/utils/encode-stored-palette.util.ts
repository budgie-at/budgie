import type { ThemePaletteInterface } from '../interface/theme-palette.interface';

export const encodeStoredPalette = (palette: ThemePaletteInterface): string => JSON.stringify(palette);
