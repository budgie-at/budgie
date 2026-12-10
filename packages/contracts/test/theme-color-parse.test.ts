import { describe, it } from '@effect/vitest';
import { expect } from 'vitest';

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

    it('returns null for anything else', () => {
        for (const value of ['', '#12', '#f008', 'ff00', '#gggggg', 'rgb(300, 0, 0)', 'rgba(0, 0, 0, 2)', 'rgb(1, 2)', 'red']) {
            expect(parseColor(value)).toBeNull();
        }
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
