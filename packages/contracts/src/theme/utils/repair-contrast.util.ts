import * as Effect from 'effect/Effect';

import { isDefined } from '@rnw-community/shared';

import { ColorRoleEnum } from '../enum/color-role.enum';
import { ThemeContrastError } from '../error/theme-contrast.error';

import { contrastRatio } from './contrast-ratio.util';
import { oklchToRgb } from './oklch-to-rgb.util';
import { rgbToOklch } from './rgb-to-oklch.util';
import { rgb } from './rgb.util';

import type { RgbaColorInterface } from '../interface/rgba-color.interface';
import type { ThemePaletteInterface } from '../interface/theme-palette.interface';

const SURFACE_ROLES = [ColorRoleEnum.BACKGROUND, ColorRoleEnum.GROUPED_BACKGROUND, ColorRoleEnum.ELEVATED_SURFACE] as const;
const MINIMUM_RATIO = 4.5;
const LIGHTNESS_STEP = 0.005;
const WHITE = rgb(255, 255, 255);
const BLACK = rgb(0, 0, 0);

const opaque = (color: RgbaColorInterface): RgbaColorInterface => ({ ...color, alpha: 1 });

const worstRatio = (color: RgbaColorInterface, surfaces: readonly RgbaColorInterface[]): number =>
    Math.min(...surfaces.map(surface => contrastRatio(opaque(color), surface)));

const repairRole = (role: ColorRoleEnum.TEXT | ColorRoleEnum.TEXT_SECONDARY, palette: ThemePaletteInterface) => {
    const color = palette.roles[role];
    const surfaces = SURFACE_ROLES.map(surfaceRole => opaque(palette.roles[surfaceRole]));

    if (worstRatio(color, surfaces) >= MINIMUM_RATIO) {
        return Effect.succeed(color);
    }

    const origin = rgbToOklch(color);
    const target = worstRatio(WHITE, surfaces) >= worstRatio(BLACK, surfaces) ? 1 : 0;
    const direction = target === 1 ? 1 : -1;
    const stepCount = Math.ceil(Math.abs(target - origin.lightness) / LIGHTNESS_STEP);
    const lightnesses = [
        ...(role === ColorRoleEnum.TEXT ? [target] : []),
        ...Array.from({ length: stepCount + 1 }, (_, index) =>
            Math.min(1, Math.max(0, origin.lightness + direction * index * LIGHTNESS_STEP))
        )
    ];
    const candidates = lightnesses.map(lightness => oklchToRgb({ ...origin, lightness }, color.alpha));
    const repaired = candidates.find(candidate => worstRatio(candidate, surfaces) >= MINIMUM_RATIO);

    return isDefined(repaired)
        ? Effect.succeed(repaired)
        : Effect.fail(
              ThemeContrastError.make({
                  role,
                  required: MINIMUM_RATIO,
                  achieved: Math.max(...candidates.map(candidate => worstRatio(candidate, surfaces)))
              })
          );
};

export const repairContrast = (palette: ThemePaletteInterface): Effect.Effect<ThemePaletteInterface, ThemeContrastError> =>
    Effect.all({
        text: repairRole(ColorRoleEnum.TEXT, palette),
        secondary: repairRole(ColorRoleEnum.TEXT_SECONDARY, palette)
    }).pipe(
        Effect.map(({ text, secondary }) => ({
            ...palette,
            roles: { ...palette.roles, [ColorRoleEnum.TEXT]: text, [ColorRoleEnum.TEXT_SECONDARY]: secondary }
        }))
    );
