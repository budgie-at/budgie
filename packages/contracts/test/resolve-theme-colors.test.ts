import { describe, it } from '@effect/vitest';
import { expect } from 'vitest';

import { DEFAULT_DARK_PALETTE } from '../src/theme/constant/default-dark-palette.constant';
import { DEFAULT_LIGHT_PALETTE } from '../src/theme/constant/default-light-palette.constant';
import { DEFAULT_THEME_SCALES } from '../src/theme/constant/default-theme-scales.constant';
import { THEME_COLOR_TOKENS } from '../src/theme/constant/theme-color-tokens.constant';
import { contrastRatio } from '../src/theme/utils/contrast-ratio.util';
import { resolveThemeColors } from '../src/theme/utils/resolve-theme-colors.util';
import { resolveThemeScales } from '../src/theme/utils/resolve-theme-scales.util';
import { rgb } from '../src/theme/utils/rgb.util';

const parseRgb = (value: string | undefined) => {
    const [red = 0, green = 0, blue = 0] = (value ?? '').match(/[\d.]+/gu)?.map(Number) ?? [];

    return rgb(red, green, blue);
};

describe('resolveThemeColors', () => {
    it('emits one --color variable per token', () => {
        expect(Object.keys(resolveThemeColors(DEFAULT_LIGHT_PALETTE))).toEqual(
            Object.keys(THEME_COLOR_TOKENS).map(name => `--color-${name}`)
        );
    });

    it('formats roles as rgb and translucent values as rgba', () => {
        const colors = resolveThemeColors(DEFAULT_LIGHT_PALETTE);

        expect(colors['--color-primary']).toBe('rgb(0, 0, 0)');
        expect(colors['--color-surface-separator']).toBe('rgba(60, 60, 67, 0.29)');
        expect(colors['--color-positive-background']).toBe('rgba(16, 185, 129, 0.1)');
    });

    it('makes every foreground readable on the background in both modes', () => {
        for (const palette of [DEFAULT_LIGHT_PALETTE, DEFAULT_DARK_PALETTE]) {
            const colors = resolveThemeColors(palette);
            const background = parseRgb(colors['--color-surface']);

            for (const name of ['default', 'positive', 'destructive', 'warning', 'pink', 'chart-1']) {
                expect(contrastRatio(parseRgb(colors[`--color-${name}-foreground`]), background)).toBeGreaterThanOrEqual(4.4);
            }
        }
    });

    it('picks the light or dark branch from the background luminance', () => {
        expect(resolveThemeColors(DEFAULT_LIGHT_PALETTE)['--color-grouped-surface-row']).toBe('rgb(255, 255, 255)');
        expect(resolveThemeColors(DEFAULT_DARK_PALETTE)['--color-grouped-surface-row']).toBe('rgb(13, 13, 13)');
    });

    it('lets an override replace a computed token', () => {
        const colors = resolveThemeColors({ ...DEFAULT_LIGHT_PALETTE, overrides: { 'positive-tile': rgb(1, 2, 3) } });

        expect(colors['--color-positive-tile']).toBe('rgb(1, 2, 3)');
    });

    it('chooses black or white text on an action color', () => {
        expect(resolveThemeColors(DEFAULT_LIGHT_PALETTE)['--color-positive-action-foreground']).toBe('rgb(255, 255, 255)');
        expect(resolveThemeColors(DEFAULT_DARK_PALETTE)['--color-positive-action-foreground']).toBe('rgb(0, 0, 0)');
    });

    it('emits a well-formed color for every token in both modes', () => {
        for (const palette of [DEFAULT_LIGHT_PALETTE, DEFAULT_DARK_PALETTE]) {
            const colors = resolveThemeColors(palette);

            for (const name of Object.keys(THEME_COLOR_TOKENS)) {
                expect(colors[`--color-${name}`]).toMatch(/^rgba?\(\d+, \d+, \d+(, [\d.]+)?\)$/u);
            }
        }
    });

    it('lets an override beat a BY_SCHEME token', () => {
        const colors = resolveThemeColors({ ...DEFAULT_DARK_PALETTE, overrides: { 'grouped-surface-row': rgb(9, 8, 7) } });

        expect(colors['--color-grouped-surface-row']).toBe('rgb(9, 8, 7)');
    });
});

describe('resolveThemeScales', () => {
    it('emits the spacing scale to padding, margin and gap in rem at 14px', () => {
        const scales = resolveThemeScales(DEFAULT_THEME_SCALES);

        expect(scales['--padding-md']).toBe('0.571rem');
        expect(scales['--margin-8xl']).toBe('2rem');
        expect(scales['--gap-xxs']).toBe('0.143rem');
        expect(scales['--text-4_5xl']).toBe('2.143rem');
        expect(scales['--radius-7xl']).toBe('1.714rem');
        expect(scales['--stroke-25']).toBe('0.156rem');
    });
});
