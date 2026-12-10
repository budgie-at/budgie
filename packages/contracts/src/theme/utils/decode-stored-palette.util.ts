import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import { isString } from '@rnw-community/shared';

import { ThemePaletteJsonSchema, ThemePaletteSchema } from '../schema/theme-palette.schema';
import { isColorRole } from '../type-guard/is-color-role.type-guard';

import { clampThemeScales } from './clamp-theme-scales.util';
import { resolvePresetPalette } from './resolve-preset-palette.util';

import type { ThemeModeEnum } from '../enum/theme-mode.enum';
import type { ThemePresetEnum } from '../enum/theme-preset.enum';
import type { ThemePaletteInterface } from '../interface/theme-palette.interface';

export const decodeStoredPalette = (json: unknown, basePreset: ThemePresetEnum, mode: ThemeModeEnum): ThemePaletteInterface => {
    const base = resolvePresetPalette(basePreset, mode);
    const decoded = isString(json)
        ? Schema.decodeOption(ThemePaletteJsonSchema)(json)
        : Schema.decodeUnknownOption(ThemePaletteSchema)(json);

    if (Option.isNone(decoded)) {
        return base;
    }

    const stored = decoded.value;
    const storedRoles = Object.entries(stored.roles ?? {}).filter(([role]) => isColorRole(role));

    return {
        roles: { ...base.roles, ...Object.fromEntries(storedRoles) },
        overrides: { ...base.overrides, ...stored.overrides },
        scales: clampThemeScales({ ...base.scales, ...stored.scales })
    };
};
