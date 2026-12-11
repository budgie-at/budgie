import { isDefined } from '@rnw-community/shared';

import { ColorRoleEnum } from '../enum/color-role.enum';

import { oklchToRgb } from './oklch-to-rgb.util';
import { rgbToOklch } from './rgb-to-oklch.util';

import type { OklchColorInterface } from '../interface/oklch-color.interface';
import type { RgbaColorInterface } from '../interface/rgba-color.interface';
import type { ThemePaletteInterface } from '../interface/theme-palette.interface';

const NEUTRAL_ROLES = [
    ColorRoleEnum.TEXT,
    ColorRoleEnum.TEXT_SECONDARY,
    ColorRoleEnum.BACKGROUND,
    ColorRoleEnum.GROUPED_BACKGROUND,
    ColorRoleEnum.ELEVATED_SURFACE,
    ColorRoleEnum.SEPARATOR,
    ColorRoleEnum.BORDER,
    ColorRoleEnum.FILL
] as const;
const HUE_FOLLOWER_ROLES = [ColorRoleEnum.ORANGE, ColorRoleEnum.CYAN, ColorRoleEnum.VIOLET, ColorRoleEnum.PINK] as const;
const ACHROMATIC_ACCENT_CHROMA = 0.02;
const NEUTRAL_TINT_RATIO = 0.08;
const NEUTRAL_TINT_MAX_CHROMA = 0.02;
const FULL_TURN_DEGREES = 360;

const wrapHue = (hue: number): number => ((hue % FULL_TURN_DEGREES) + FULL_TURN_DEGREES) % FULL_TURN_DEGREES;

export const generatePaletteFromAccent = (base: ThemePaletteInterface, accent: RgbaColorInterface): ThemePaletteInterface => {
    const accentOklch = rgbToOklch(accent);
    const baseAccentOklch = rgbToOklch(base.roles[ColorRoleEnum.ACCENT]);
    const hueOffset = baseAccentOklch.chroma < ACHROMATIC_ACCENT_CHROMA ? null : accentOklch.hue - baseAccentOklch.hue;
    const tintChroma = Math.min(NEUTRAL_TINT_MAX_CHROMA, accentOklch.chroma * NEUTRAL_TINT_RATIO);

    const recolor = (
        role: ColorRoleEnum,
        pick: (origin: OklchColorInterface) => Pick<OklchColorInterface, 'chroma' | 'hue'>
    ): [ColorRoleEnum, RgbaColorInterface] => {
        const source = base.roles[role];
        const origin = rgbToOklch(source);

        return [role, oklchToRgb({ lightness: origin.lightness, ...pick(origin) }, source.alpha)];
    };

    const recolored =
        accentOklch.chroma < ACHROMATIC_ACCENT_CHROMA
            ? []
            : [
                  ...HUE_FOLLOWER_ROLES.map(role =>
                      recolor(role, origin => ({
                          chroma: origin.chroma,
                          hue: isDefined(hueOffset) ? wrapHue(origin.hue + hueOffset) : accentOklch.hue
                      }))
                  ),
                  ...NEUTRAL_ROLES.map(role => recolor(role, () => ({ chroma: tintChroma, hue: accentOklch.hue })))
              ];

    return {
        ...base,
        roles: { ...base.roles, ...Object.fromEntries(recolored), [ColorRoleEnum.ACCENT]: { ...accent, alpha: 1 } },
        overrides: {}
    };
};
