import { describe, it } from '@effect/vitest';
import { expect } from 'vitest';

import { gamutMapOklch } from '../src/theme/utils/gamut-map-oklch.util';
import { oklabToLinearRgb } from '../src/theme/utils/oklab-to-linear-rgb.util';
import { oklchToOklab } from '../src/theme/utils/oklch-to-oklab.util';
import { oklchToRgb } from '../src/theme/utils/oklch-to-rgb.util';
import { rgbToOklch } from '../src/theme/utils/rgb-to-oklch.util';
import { rgb } from '../src/theme/utils/rgb.util';

describe('rgbToOklch', () => {
    it('matches the CSS Color 4 values for pure red', () => {
        const red = rgbToOklch(rgb(255, 0, 0));

        expect(red.lightness).toBeCloseTo(0.628, 3);
        expect(red.chroma).toBeCloseTo(0.2577, 3);
        expect(red.hue).toBeCloseTo(29.23, 1);
    });

    it('matches pure green and pure blue', () => {
        const green = rgbToOklch(rgb(0, 255, 0));
        const blue = rgbToOklch(rgb(0, 0, 255));

        expect(green.lightness).toBeCloseTo(0.8664, 3);
        expect(green.chroma).toBeCloseTo(0.2948, 3);
        expect(green.hue).toBeCloseTo(142.5, 1);
        expect(blue.lightness).toBeCloseTo(0.452, 3);
        expect(blue.chroma).toBeCloseTo(0.3132, 3);
        expect(blue.hue).toBeCloseTo(264.05, 1);
    });

    it('matches the Budgie accent #2b7fff', () => {
        const accent = rgbToOklch(rgb(43, 127, 255));

        expect(accent.lightness).toBeCloseTo(0.6187, 3);
        expect(accent.chroma).toBeCloseTo(0.2067, 3);
        expect(accent.hue).toBeCloseTo(259.23, 1);
    });

    it('maps white, black and gray to zero chroma and hue 0', () => {
        const white = rgbToOklch(rgb(255, 255, 255));

        expect(white.lightness).toBeCloseTo(1, 4);
        expect(white.chroma).toBeCloseTo(0, 4);
        expect(white.hue).toBe(0);
        expect(rgbToOklch(rgb(0, 0, 0))).toEqual({ lightness: 0, chroma: 0, hue: 0 });

        const gray = rgbToOklch(rgb(128, 128, 128));

        expect(gray.lightness).toBeCloseTo(0.5999, 3);
        expect(gray.hue).toBe(0);
    });

    it('round-trips sRGB colors through OKLCH', () => {
        for (const color of [
            rgb(43, 127, 255),
            rgb(255, 105, 0),
            rgb(106, 106, 112),
            rgb(240, 177, 0),
            rgb(8, 116, 146),
            rgb(0, 0, 0),
            rgb(255, 255, 255)
        ]) {
            const back = oklchToRgb(rgbToOklch(color));

            expect(back.red).toBeCloseTo(color.red, 0);
            expect(back.green).toBeCloseTo(color.green, 0);
            expect(back.blue).toBeCloseTo(color.blue, 0);
            expect(back.alpha).toBe(1);
        }
    });
});

describe('gamutMapOklch', () => {
    it('keeps an in-gamut color as it is', () => {
        const color = { lightness: 0.6, chroma: 0.1, hue: 30 };

        expect(gamutMapOklch(color)).toEqual(color);
    });

    it('reduces chroma, and only chroma, for an out-of-gamut color', () => {
        const mapped = gamutMapOklch({ lightness: 0.9, chroma: 0.4, hue: 142 });
        const linear = oklabToLinearRgb(oklchToOklab(mapped));

        expect(mapped.lightness).toBe(0.9);
        expect(mapped.hue).toBe(142);
        expect(mapped.chroma).toBeLessThan(0.4);
        expect(mapped.chroma).toBeGreaterThan(0.1);
        expect([linear.red, linear.green, linear.blue].every(channel => channel >= -1e-4 && channel <= 1 + 1e-4)).toBe(true);
    });
});

describe('oklchToRgb', () => {
    it('carries the alpha through and clamps lightness', () => {
        expect(oklchToRgb({ lightness: 0.5, chroma: 0, hue: 0 }, 0.4).alpha).toBe(0.4);

        const overexposed = oklchToRgb({ lightness: 1.2, chroma: 0.1, hue: 30 });

        expect(overexposed.red).toBeCloseTo(255, 1);
        expect(overexposed.green).toBeCloseTo(255, 1);
        expect(overexposed.blue).toBeCloseTo(255, 1);
    });

    it('returns equal channels for an achromatic color', () => {
        const gray = oklchToRgb({ lightness: 0.5, chroma: 0, hue: 0 });

        expect(gray.green).toBeCloseTo(gray.red, 6);
        expect(gray.blue).toBeCloseTo(gray.red, 6);
    });
});
