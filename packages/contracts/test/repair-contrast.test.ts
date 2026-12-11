import { describe, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import { expect } from 'vitest';

import { DEFAULT_DARK_PALETTE } from '../src/theme/constant/default-dark-palette.constant';
import { DEFAULT_LIGHT_PALETTE } from '../src/theme/constant/default-light-palette.constant';
import { ColorRoleEnum } from '../src/theme/enum/color-role.enum';
import { contrastRatio } from '../src/theme/utils/contrast-ratio.util';
import { repairContrast } from '../src/theme/utils/repair-contrast.util';
import { rgbToOklch } from '../src/theme/utils/rgb-to-oklch.util';
import { rgb } from '../src/theme/utils/rgb.util';

import type { RgbaColorInterface } from '../src/theme/interface/rgba-color.interface';
import type { ThemePaletteInterface } from '../src/theme/interface/theme-palette.interface';

const withSurfaces = (base: ThemePaletteInterface, color: RgbaColorInterface): ThemePaletteInterface => ({
    ...base,
    roles: {
        ...base.roles,
        [ColorRoleEnum.BACKGROUND]: color,
        [ColorRoleEnum.GROUPED_BACKGROUND]: color,
        [ColorRoleEnum.ELEVATED_SURFACE]: color
    }
});

describe('repairContrast', () => {
    it.effect('leaves both Default palettes untouched', () =>
        Effect.gen(function* () {
            expect(yield* repairContrast(DEFAULT_LIGHT_PALETTE)).toEqual(DEFAULT_LIGHT_PALETTE);
            expect(yield* repairContrast(DEFAULT_DARK_PALETTE)).toEqual(DEFAULT_DARK_PALETTE);
        })
    );

    it.effect('turns black text on a dark navy surface into white and lifts the secondary text to AA', () =>
        Effect.gen(function* () {
            const navy = rgb(20, 24, 40);
            const repaired = yield* repairContrast(withSurfaces(DEFAULT_LIGHT_PALETTE, navy));
            const text = repaired.roles[ColorRoleEnum.TEXT];
            const secondary = repaired.roles[ColorRoleEnum.TEXT_SECONDARY];

            expect(text.red).toBeCloseTo(255, 0);
            expect(text.green).toBeCloseTo(255, 0);
            expect(text.blue).toBeCloseTo(255, 0);
            expect(contrastRatio(secondary, navy)).toBeGreaterThanOrEqual(4.5);
            expect(rgbToOklch(secondary).lightness).toBeGreaterThan(
                rgbToOklch(DEFAULT_LIGHT_PALETTE.roles[ColorRoleEnum.TEXT_SECONDARY]).lightness
            );
        })
    );

    it.effect('turns white text on a pale surface into black and darkens the secondary text to AA', () =>
        Effect.gen(function* () {
            const cream = rgb(250, 250, 245);
            const repaired = yield* repairContrast(withSurfaces(DEFAULT_DARK_PALETTE, cream));
            const text = repaired.roles[ColorRoleEnum.TEXT];

            expect(text.red).toBeCloseTo(0, 0);
            expect(text.green).toBeCloseTo(0, 0);
            expect(text.blue).toBeCloseTo(0, 0);
            expect(contrastRatio(repaired.roles[ColorRoleEnum.TEXT_SECONDARY], cream)).toBeGreaterThanOrEqual(4.5);
        })
    );

    it.effect('changes only lightness for the secondary text and stops at the first passing step', () =>
        Effect.gen(function* () {
            const bluish = rgb(120, 120, 200);
            const palette: ThemePaletteInterface = {
                ...DEFAULT_LIGHT_PALETTE,
                roles: { ...DEFAULT_LIGHT_PALETTE.roles, [ColorRoleEnum.TEXT_SECONDARY]: bluish }
            };
            const repaired = yield* repairContrast(palette);
            const before = rgbToOklch(bluish);
            const after = rgbToOklch(repaired.roles[ColorRoleEnum.TEXT_SECONDARY]);
            const ratio = Math.min(
                ...[ColorRoleEnum.BACKGROUND, ColorRoleEnum.GROUPED_BACKGROUND, ColorRoleEnum.ELEVATED_SURFACE].map(surface =>
                    contrastRatio(repaired.roles[ColorRoleEnum.TEXT_SECONDARY], repaired.roles[surface])
                )
            );

            expect(after.lightness).toBeLessThan(before.lightness);
            expect(after.chroma).toBeCloseTo(before.chroma, 3);
            expect(Math.abs(after.hue - before.hue)).toBeLessThan(0.5);
            expect(ratio).toBeGreaterThanOrEqual(4.5);
            expect(ratio).toBeLessThan(5);
        })
    );

    it.effect('does not touch any other role, the overrides or the scales', () =>
        Effect.gen(function* () {
            const repaired = yield* repairContrast(withSurfaces(DEFAULT_LIGHT_PALETTE, rgb(20, 24, 40)));

            expect(repaired.roles[ColorRoleEnum.ACCENT]).toBe(DEFAULT_LIGHT_PALETTE.roles[ColorRoleEnum.ACCENT]);
            expect(repaired.overrides).toBe(DEFAULT_LIGHT_PALETTE.overrides);
            expect(repaired.scales).toBe(DEFAULT_LIGHT_PALETTE.scales);
        })
    );

    it.effect('fails with a typed ThemeContrastError when the surfaces disagree', () =>
        Effect.gen(function* () {
            const palette: ThemePaletteInterface = {
                ...DEFAULT_LIGHT_PALETTE,
                roles: {
                    ...DEFAULT_LIGHT_PALETTE.roles,
                    [ColorRoleEnum.BACKGROUND]: rgb(255, 255, 255),
                    [ColorRoleEnum.GROUPED_BACKGROUND]: rgb(0, 0, 0),
                    [ColorRoleEnum.ELEVATED_SURFACE]: rgb(119, 119, 119)
                }
            };
            const error = yield* Effect.flip(repairContrast(palette));

            expect(error._tag).toBe('ThemeContrastError');
            expect(error.role).toBe(ColorRoleEnum.TEXT);
            expect(error.required).toBe(4.5);
            expect(error.achieved).toBeLessThan(4.5);
        })
    );
});
