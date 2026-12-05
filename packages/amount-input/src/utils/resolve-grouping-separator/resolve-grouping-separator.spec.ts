import { describe, expect, it } from 'vitest';

import { resolveGroupingSeparator } from './resolve-grouping-separator.util';

describe('resolveGroupingSeparator', () => {
    it.each([
        { name: 'a comma beside a dot decimal', decimalSeparator: '.', groupingSeparator: ',', expected: ',' },
        { name: 'a space beside a comma decimal', decimalSeparator: ',', groupingSeparator: ' ', expected: ' ' },
        { name: 'a dot beside a comma decimal', decimalSeparator: ',', groupingSeparator: '.', expected: '.' },
        { name: 'a comma that equals a comma decimal', decimalSeparator: ',', groupingSeparator: ',', expected: ' ' },
        { name: 'a dot that equals a dot decimal', decimalSeparator: '.', groupingSeparator: '.', expected: ' ' }
    ])('keeps $name distinct', ({ decimalSeparator, groupingSeparator, expected }) => {
        expect.hasAssertions();

        expect(resolveGroupingSeparator(decimalSeparator, groupingSeparator)).toBe(expected);
    });
});
