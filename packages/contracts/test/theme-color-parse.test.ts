import { describe, it } from '@effect/vitest';
import { expect } from 'vitest';

import { CSS_NAMED_COLORS } from '../src/theme/constant/css-named-colors.constant';
import { parseColor } from '../src/theme/utils/parse-color.util';
import { rgb } from '../src/theme/utils/rgb.util';
import { rgbaToHex } from '../src/theme/utils/rgba-to-hex.util';

describe('parseColor', () => {
    it('parses 3, 6 and 8 digit hex with a leading hash', () => {
        expect(parseColor('#fff')).toEqual(rgb(255, 255, 255));
        expect(parseColor('#2B7FFF')).toEqual(rgb(43, 127, 255));
        expect(parseColor('#2b7fff80')).toEqual(rgb(43, 127, 255, 0.502));
    });

    it('parses hex without a leading hash', () => {
        expect(parseColor('FF0000')).toEqual(rgb(255, 0, 0));
        expect(parseColor('f00')).toEqual(rgb(255, 0, 0));
        expect(parseColor('2b7fff80')).toEqual(rgb(43, 127, 255, 0.502));
    });

    it('trims and ignores case', () => {
        expect(parseColor('  #FfF ')).toEqual(rgb(255, 255, 255));
    });

    it('parses rgb and rgba with commas or spaces', () => {
        expect(parseColor('rgb(43, 127, 255)')).toEqual(rgb(43, 127, 255));
        expect(parseColor('rgba(60, 60, 67, 0.29)')).toEqual(rgb(60, 60, 67, 0.29));
        expect(parseColor('rgb(43 127 255 / 0.5)')).toEqual(rgb(43, 127, 255, 0.5));
    });

    it('rejects pathological whitespace quickly', () => {
        const started = performance.now();

        expect(parseColor(`rgb(${'\t'.repeat(10_000)}1)`)).toBeNull();
        expect(parseColor(`rgb(1,${' '.repeat(10_000)}2,3)`)).toBeNull();
        expect(parseColor('a'.repeat(10_000))).toBeNull();
        expect(performance.now() - started).toBeLessThan(100);
    });

    it('returns null for anything else', () => {
        for (const value of ['', '#12', '#f008', 'ff00', '#gggggg', 'rgb(300, 0, 0)', 'rgba(0, 0, 0, 2)', 'rgb(1, 2)', 'notacolor']) {
            expect(parseColor(value)).toBeNull();
        }
    });
});

describe('parseColor alpha pattern', () => {
    it('rejects a long digit run that is not a valid alpha without hanging', () => {
        expect(parseColor(`rgba(1, 2, 3, ${'1'.repeat(40)}x)`)).toBeNull();
        expect(parseColor(`rgba(1, 2, 3, ${'0'.repeat(40)}.)`)).toEqual(rgb(1, 2, 3, 0));
        expect(parseColor('rgba(1, 2, 3, .5)')).toEqual(rgb(1, 2, 3, 0.5));
        expect(parseColor('rgba(1, 2, 3, 1.)')).toEqual(rgb(1, 2, 3, 1));
    });
});

describe('rgbaToHex', () => {
    it('writes opaque colors as 6 digits and translucent ones as 8', () => {
        expect(rgbaToHex(rgb(43, 127, 255))).toBe('#2B7FFF');
        expect(rgbaToHex(rgb(60, 60, 67, 0.29))).toBe('#3C3C434A');
    });

    it('round-trips through parseColor', () => {
        expect(parseColor(rgbaToHex(rgb(43, 127, 255)))).toEqual(rgb(43, 127, 255));
    });
});

describe('parseColor named colors', () => {
    it('parses named colors ignoring case, spaces, dashes and underscores', () => {
        expect(parseColor('Teal')).toEqual(rgb(0, 128, 128));
        expect(parseColor('rebeccapurple')).toEqual(rgb(102, 51, 153));
        expect(parseColor('Light Blue')).toEqual(rgb(173, 216, 230));
        expect(parseColor('dark-slate_gray')).toEqual(rgb(47, 79, 79));
    });

    it('does not read object prototype keys as colors', () => {
        for (const value of ['toString', 'constructor', '__proto__', 'notacolor']) {
            expect(parseColor(value)).toBeNull();
        }
    });

    it('ships exactly the 148 CSS color names, each a valid opaque hex', () => {
        const names = Object.keys(CSS_NAMED_COLORS);

        expect(names).toHaveLength(148);
        expect(names.every(name => parseColor(name)?.alpha === 1)).toBe(true);
        expect(parseColor('grey')).toEqual(parseColor('gray'));
    });
});
