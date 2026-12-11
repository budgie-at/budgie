import { describe, it } from '@effect/vitest';
import { expect } from 'vitest';

import { DEFAULT_THEME_SCALES } from '../src/theme/constant/default-theme-scales.constant';
import { clampThemeScales } from '../src/theme/utils/clamp-theme-scales.util';
import { resolveThemeScales } from '../src/theme/utils/resolve-theme-scales.util';

describe('clampThemeScales', () => {
    it('keeps in-range multipliers untouched', () => {
        expect(clampThemeScales({ ...DEFAULT_THEME_SCALES, spacing: 1.1, radius: 1.5, text: 1.2 })).toMatchObject({
            spacing: 1.1,
            radius: 1.5,
            text: 1.2
        });
    });

    it('clamps each multiplier to its own range', () => {
        expect(clampThemeScales({ ...DEFAULT_THEME_SCALES, spacing: 3, radius: -1, text: 0.1 })).toMatchObject({
            spacing: 1.25,
            radius: 0,
            text: 0.85
        });
    });
});

describe('resolveThemeScales with scales', () => {
    it('reproduces the Phase 0 values at multiplier 1', () => {
        const scales = resolveThemeScales(DEFAULT_THEME_SCALES);

        expect(scales['--padding-md']).toBe('0.571rem');
        expect(scales['--margin-8xl']).toBe('2rem');
        expect(scales['--gap-xxs']).toBe('0.143rem');
        expect(scales['--text-4_5xl']).toBe('2.143rem');
        expect(scales['--radius-7xl']).toBe('1.714rem');
        expect(scales['--stroke-25']).toBe('0.156rem');
    });

    it('applies the spacing multiplier to padding, margin and gap only', () => {
        const scales = resolveThemeScales({ ...DEFAULT_THEME_SCALES, spacing: 1.25 });

        expect(scales['--padding-md']).toBe('0.714rem');
        expect(scales['--margin-md']).toBe('0.714rem');
        expect(scales['--gap-md']).toBe('0.714rem');
        expect(scales['--radius-md']).toBe('0.571rem');
        expect(scales['--text-md']).toBe('1.143rem');
    });

    it('applies the radius and text multipliers independently', () => {
        const scales = resolveThemeScales({ ...DEFAULT_THEME_SCALES, radius: 0, text: 1.3 });

        expect(scales['--radius-md']).toBe('0rem');
        expect(scales['--text-md']).toBe('1.486rem');
        expect(scales['--padding-md']).toBe('0.571rem');
    });

    it('lets a px override replace the multiplied value and never scales stroke-25', () => {
        const scales = resolveThemeScales({ ...DEFAULT_THEME_SCALES, radius: 2, overrides: { 'radius-md': 7 } });

        expect(scales['--radius-md']).toBe('0.5rem');
        expect(scales['--radius-lg']).toBe('1.429rem');
        expect(scales['--stroke-25']).toBe('0.156rem');
    });

    it('clamps out-of-range multipliers before resolving', () => {
        expect(resolveThemeScales({ ...DEFAULT_THEME_SCALES, spacing: 9 })['--padding-md']).toBe('0.714rem');
    });
});
