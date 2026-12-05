import { describe, expect, it } from 'vitest';

import { sanitizeAmountText } from './sanitize-amount-text.util';

describe('sanitizeAmountText', () => {
    it('keeps the decimal separator when the fraction fits the decimal places', () => {
        expect.hasAssertions();

        expect(sanitizeAmountText('12,50', ',', ' ', 2)).toBe('12,50');
    });

    it('drops grouping separators and letters', () => {
        expect.hasAssertions();

        expect(sanitizeAmountText('1 234a', ',', ' ', 2)).toBe('1234');
    });

    it('drops the decimal separator when no decimal places are allowed', () => {
        expect.hasAssertions();

        expect(sanitizeAmountText('12,5', ',', ' ', 0)).toBe('125');
    });

    it('keeps a trailing separator typed as the decimal point', () => {
        expect.hasAssertions();

        expect(sanitizeAmountText('12.', ',', ' ', 2)).toBe('12,');
    });

    it('returns an empty string for empty input', () => {
        expect.hasAssertions();

        expect(sanitizeAmountText('', ',', ' ', 2)).toBe('');
    });
    it('keeps a pasted dot as the decimal separator in a comma locale', () => {
        expect.hasAssertions();

        expect(sanitizeAmountText('1234567.89', ',', ' ', 2)).toBe('1234567,89');
    });

    it('drops a dot followed by a full group in a comma locale', () => {
        expect.hasAssertions();

        expect(sanitizeAmountText('1.234', ',', ' ', 2)).toBe('1234');
    });

    it('drops the locale grouping separator followed by fewer digits than a group', () => {
        expect.hasAssertions();

        expect(sanitizeAmountText('1,23', '.', ',', 2)).toBe('123');
    });
});
