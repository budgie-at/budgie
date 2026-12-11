import { describe, it } from '@effect/vitest';
import { expect } from 'vitest';

import { DEFAULT_DARK_PALETTE } from '../src/theme/constant/default-dark-palette.constant';
import { DEFAULT_LIGHT_PALETTE } from '../src/theme/constant/default-light-palette.constant';
import { ColorRoleEnum } from '../src/theme/enum/color-role.enum';
import { generatePaletteFromAccent } from '../src/theme/utils/generate-palette-from-accent.util';
import { rgbToOklch } from '../src/theme/utils/rgb-to-oklch.util';
import { rgb } from '../src/theme/utils/rgb.util';

const FULL_TURN = 360;
const RED = rgb(255, 0, 0);

const hueDistance = (first: number, second: number): number => {
    const difference = (((first - second) % FULL_TURN) + FULL_TURN) % FULL_TURN;

    return Math.min(difference, FULL_TURN - difference);
};

describe('generatePaletteFromAccent', () => {
    const base = { ...DEFAULT_LIGHT_PALETTE, overrides: { 'default-fill': rgb(1, 2, 3) } };
    const result = generatePaletteFromAccent(base, RED);

    it('uses the accent exactly and drops the old overrides', () => {
        expect(result.roles[ColorRoleEnum.ACCENT]).toEqual(RED);
        expect(result.overrides).toEqual({});
        expect(result.scales).toBe(base.scales);
    });

    it('leaves the semantic roles alone', () => {
        for (const role of [ColorRoleEnum.POSITIVE, ColorRoleEnum.NEGATIVE, ColorRoleEnum.WARNING]) {
            expect(result.roles[role]).toEqual(base.roles[role]);
        }
    });

    it('rotates ORANGE, CYAN, VIOLET and PINK by the accent hue offset and keeps their lightness', () => {
        const offset = rgbToOklch(RED).hue - rgbToOklch(base.roles[ColorRoleEnum.ACCENT]).hue;

        for (const role of [ColorRoleEnum.ORANGE, ColorRoleEnum.CYAN, ColorRoleEnum.VIOLET, ColorRoleEnum.PINK]) {
            const before = rgbToOklch(base.roles[role]);
            const after = rgbToOklch(result.roles[role]);

            expect(after.lightness).toBeCloseTo(before.lightness, 3);
            expect(hueDistance(after.hue, before.hue + offset)).toBeLessThan(0.5);
            expect(after.chroma).toBeLessThanOrEqual(before.chroma + 0.001);
        }
    });

    it('keeps the six chart roles exactly as in the base palette', () => {
        for (const role of [
            ColorRoleEnum.CHART_1,
            ColorRoleEnum.CHART_2,
            ColorRoleEnum.CHART_3,
            ColorRoleEnum.CHART_4,
            ColorRoleEnum.CHART_5,
            ColorRoleEnum.CHART_6
        ]) {
            expect(result.roles[role]).toEqual(base.roles[role]);
        }
    });

    it('tints the neutrals toward the accent hue and keeps their lightness and alpha', () => {
        const before = rgbToOklch(base.roles[ColorRoleEnum.TEXT_SECONDARY]);
        const after = rgbToOklch(result.roles[ColorRoleEnum.TEXT_SECONDARY]);

        expect(after.lightness).toBeCloseTo(before.lightness, 3);
        expect(after.chroma).toBeCloseTo(0.02, 3);
        expect(hueDistance(after.hue, rgbToOklch(RED).hue)).toBeLessThan(0.5);
        expect(result.roles[ColorRoleEnum.SEPARATOR].alpha).toBe(base.roles[ColorRoleEnum.SEPARATOR].alpha);
        expect(result.roles[ColorRoleEnum.FILL].alpha).toBe(base.roles[ColorRoleEnum.FILL].alpha);
    });

    it('changes only the accent for a gray accent', () => {
        const gray = rgb(128, 128, 128);
        const grayResult = generatePaletteFromAccent(DEFAULT_DARK_PALETTE, gray);

        expect(grayResult.roles).toEqual({ ...DEFAULT_DARK_PALETTE.roles, [ColorRoleEnum.ACCENT]: gray });
    });

    it('uses the new accent hue directly for the followers when the base accent is achromatic', () => {
        const grayBase = { ...base, roles: { ...base.roles, [ColorRoleEnum.ACCENT]: rgb(128, 128, 128) } };
        const grayResult = generatePaletteFromAccent(grayBase, RED);

        for (const role of [ColorRoleEnum.ORANGE, ColorRoleEnum.CYAN, ColorRoleEnum.VIOLET, ColorRoleEnum.PINK]) {
            expect(hueDistance(rgbToOklch(grayResult.roles[role]).hue, rgbToOklch(RED).hue)).toBeLessThan(1);
        }
    });

    it('forces the accent alpha to 1', () => {
        expect(generatePaletteFromAccent(base, rgb(255, 0, 0, 0.3)).roles[ColorRoleEnum.ACCENT].alpha).toBe(1);
    });
});
