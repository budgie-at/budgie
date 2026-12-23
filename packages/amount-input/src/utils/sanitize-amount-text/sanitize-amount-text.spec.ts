import { describe, expect, it } from 'bun:test';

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

    it('drops the fraction when no decimal places are allowed', () => {
        expect.hasAssertions();

        expect(sanitizeAmountText('12,5', ',', ' ', 0)).toBe('12');
    });

    it('drops a trailing separator when no decimal places are allowed', () => {
        expect.hasAssertions();

        expect(sanitizeAmountText('12,', ',', ' ', 0)).toBe('12');
    });

    it('truncates extra digits after the locale decimal separator', () => {
        expect.hasAssertions();

        expect(sanitizeAmountText('12.345', '.', ',', 2)).toBe('12.34');
    });

    it('truncates extra digits after a pasted dot that cannot be a group in a comma locale', () => {
        expect.hasAssertions();

        expect(sanitizeAmountText('12.3456', ',', ' ', 2)).toBe('12,34');
    });

    it('truncates extra digits after a decimal that follows a grouping mark', () => {
        expect.hasAssertions();

        expect(sanitizeAmountText('1,234.567', ',', ' ', 2)).toBe('1234,56');
    });

    it('reads repeated locale decimal marks followed by a full group as grouping', () => {
        expect.hasAssertions();

        expect(sanitizeAmountText('1.234.567', '.', ',', 2)).toBe('1234567');
    });

    it('keeps three fraction digits when three decimal places are allowed', () => {
        expect.hasAssertions();

        expect(sanitizeAmountText('1.234', ',', ' ', 3)).toBe('1,234');
    });

    it.each([
        { text: '12.5.', decimalSeparator: '.', groupingSeparator: ',', expected: '12.5' },
        { text: '1,234.56.', decimalSeparator: '.', groupingSeparator: ',', expected: '1234.56' },
        { text: '12,5,', decimalSeparator: ',', groupingSeparator: ' ', expected: '12,5' },
        { text: '12,5.', decimalSeparator: ',', groupingSeparator: ' ', expected: '12,5' }
    ])('drops a trailing mark after an existing fraction in $text', ({ text, decimalSeparator, groupingSeparator, expected }) => {
        expect.hasAssertions();

        expect(sanitizeAmountText(text, decimalSeparator, groupingSeparator, 2)).toBe(expected);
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

    it('reads a very long trailing separator run once without recursing', () => {
        expect.hasAssertions();

        expect(sanitizeAmountText(`12.5${'.'.repeat(5000)}`, '.', ',', 2)).toBe('12.5');
    });
});
