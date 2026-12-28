import { describe, expect, it } from 'bun:test';

import { createIntl } from '@formatjs/intl';

import { formatDigits } from '../src/@generic/utils/format-digits.util';

import type { IntlShape } from '@formatjs/intl';

const intl = createIntl({ locale: 'en' });

const halfEvenIntl: IntlShape = {
    ...intl,
    formatNumber: (value, options) =>
        new Intl.NumberFormat('en', {
            minimumFractionDigits: options?.minimumFractionDigits,
            maximumFractionDigits: options?.maximumFractionDigits,
            roundingMode: 'halfEven'
        }).format(value)
};

describe('formatDigits', () => {
    it.each([
        [122.5, 0, '€123'],
        [-122.5, 0, '-€123'],
        [123.5, 0, '€124'],
        [122.49, 0, '€122'],
        [122.51, 0, '€123'],
        [-122.49, 0, '-€122'],
        [-122.51, 0, '-€123'],
        [1.005, 2, '€1.01'],
        [-1.005, 2, '-€1.01'],
        [0.285, 2, '€0.29'],
        [0.284, 2, '€0.28'],
        [0.286, 2, '€0.29'],
        [0.000000125, 8, '€0.00000013'],
        [122.5, 2, '€122.50']
    ])('rounds %d at %d decimals away from zero on a half-even platform', (value, fractionDigits, expected) => {
        expect(formatDigits(halfEvenIntl, value, '€', fractionDigits)).toBe(expected);
    });

    it('rounds at the upper bound of a decimal range', () => {
        expect(formatDigits(halfEvenIntl, '1.125', '', [0, 2])).toBe('1.13');
        expect(formatDigits(halfEvenIntl, 5, '', [0, 2])).toBe('5');
    });
});
