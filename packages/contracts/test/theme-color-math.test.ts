import { describe, it } from '@effect/vitest';
import { expect } from 'vitest';

import { contrastRatio } from '../src/theme/utils/contrast-ratio.util';
import { mixColors } from '../src/theme/utils/mix-colors.util';
import { relativeLuminance } from '../src/theme/utils/relative-luminance.util';
import { rgb } from '../src/theme/utils/rgb.util';

describe('theme color math', () => {
    it('builds opaque colors by default', () => {
        expect(rgb(1, 2, 3)).toEqual({ r: 1, g: 2, b: 3, a: 1 });
    });

    it('mixes channels and alpha linearly toward the target', () => {
        expect(mixColors(rgb(0, 0, 0), rgb(255, 255, 255, 0), 0.5)).toEqual({ r: 127.5, g: 127.5, b: 127.5, a: 0.5 });
    });

    it('measures WCAG luminance at the extremes', () => {
        expect(relativeLuminance(rgb(0, 0, 0))).toBe(0);
        expect(relativeLuminance(rgb(255, 255, 255))).toBeCloseTo(1, 5);
    });

    it('rates black on white at 21:1 regardless of order', () => {
        expect(contrastRatio(rgb(0, 0, 0), rgb(255, 255, 255))).toBeCloseTo(21, 5);
        expect(contrastRatio(rgb(255, 255, 255), rgb(0, 0, 0))).toBeCloseTo(21, 5);
    });
});
