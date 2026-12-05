import { describe, expect, it } from 'vitest';

import { applyAmountEdit } from './apply-amount-edit.util';

const DOT_FORMAT = { decimalSeparator: '.', groupingSeparator: ',', decimalPlaces: 2 };
const COMMA_FORMAT = { decimalSeparator: ',', groupingSeparator: ' ', decimalPlaces: 2 };
const COMMA_DOT_FORMAT = { decimalSeparator: ',', groupingSeparator: '.', decimalPlaces: 2 };
const COMMA_THIN_FORMAT = { decimalSeparator: ',', groupingSeparator: '\u202F', decimalPlaces: 2 };

describe('applyAmountEdit', () => {
    it.each([
        {
            name: 'a digit typed at the end',
            previous: '123',
            next: '1234',
            format: DOT_FORMAT,
            expected: { text: '1,234', value: 1234, caret: 5 }
        },
        {
            name: 'a digit typed into a grouped value',
            previous: '123,456',
            next: '123,4567',
            format: DOT_FORMAT,
            expected: { text: '1,234,567', value: 1_234_567, caret: 9 }
        },
        {
            name: 'a digit deleted at the end',
            previous: '1,234',
            next: '1,23',
            format: DOT_FORMAT,
            expected: { text: '123', value: 123, caret: 3 }
        },
        {
            name: 'the decimal separator typed',
            previous: '1,234',
            next: '1,234.',
            format: DOT_FORMAT,
            expected: { text: '1,234.', value: 1234, caret: 6 }
        },
        {
            name: 'decimal digits left ungrouped',
            previous: '1,234.5',
            next: '1,234.56',
            format: DOT_FORMAT,
            expected: { text: '1,234.56', value: 1234.56, caret: 8 }
        },
        {
            name: 'a deleted grouping separator as the digit before it',
            previous: '1,234',
            next: '1234',
            format: DOT_FORMAT,
            expected: { text: '234', value: 234, caret: 0 }
        },
        {
            name: 'a deleted space separator as the digit before it',
            previous: '12 345 678',
            next: '12 345678',
            format: COMMA_FORMAT,
            expected: { text: '1 234 678', value: 1_234_678, caret: 5 }
        },
        {
            name: 'a digit typed in the middle with the caret after it',
            previous: '1,234',
            next: '15,234',
            format: DOT_FORMAT,
            expected: { text: '15,234', value: 15_234, caret: 2 }
        },
        {
            name: 'a digit typed in the middle that regroups the value',
            previous: '123,456',
            next: '1293,456',
            format: DOT_FORMAT,
            expected: { text: '1,293,456', value: 1_293_456, caret: 4 }
        },
        {
            name: 'a pasted dot decimal value',
            previous: '',
            next: '1234567.89',
            format: DOT_FORMAT,
            expected: { text: '1,234,567.89', value: 1_234_567.89, caret: 12 }
        },
        {
            name: 'a pasted dot decimal value in a comma locale',
            previous: '',
            next: '1234567.89',
            format: COMMA_FORMAT,
            expected: { text: '1 234 567,89', value: 1_234_567.89, caret: 12 }
        },
        {
            name: 'a pasted spaced comma value',
            previous: '',
            next: '1 234,5',
            format: COMMA_FORMAT,
            expected: { text: '1 234,5', value: 1234.5, caret: 7 }
        },
        {
            name: 'a comma typed as the decimal separator in a comma locale',
            previous: '1.234',
            next: '1.234,',
            format: COMMA_DOT_FORMAT,
            expected: { text: '1.234,', value: 1234, caret: 6 }
        },
        {
            name: 'a decimal digit typed after a comma in a comma locale',
            previous: '1.234,',
            next: '1.234,5',
            format: COMMA_DOT_FORMAT,
            expected: { text: '1.234,5', value: 1234.5, caret: 7 }
        },
        {
            name: 'a digit typed into a value grouped with the comma fallback',
            previous: '123\u202F456',
            next: '123\u202F4567',
            format: COMMA_THIN_FORMAT,
            expected: { text: '1\u202F234\u202F567', value: 1_234_567, caret: 9 }
        },
        {
            name: 'a comma decimal typed into a value grouped with the comma fallback',
            previous: '1\u202F234',
            next: '1\u202F234,5',
            format: COMMA_THIN_FORMAT,
            expected: { text: '1\u202F234,5', value: 1234.5, caret: 7 }
        }
    ])('applies $name', ({ previous, next, format, expected }) => {
        expect.hasAssertions();

        expect(applyAmountEdit(previous, next, format, format.groupingSeparator)).toStrictEqual(expected);
    });

    it('keeps the text ungrouped without a display separator', () => {
        expect.hasAssertions();

        expect(applyAmountEdit('123', '1234', DOT_FORMAT, '')).toStrictEqual({ text: '1234', value: 1234, caret: 4 });
    });

    it('deletes a plain separator character without a display separator', () => {
        expect.hasAssertions();

        expect(applyAmountEdit('12', '1', DOT_FORMAT, '')).toStrictEqual({ text: '1', value: 1, caret: 1 });
    });

    it('returns null when the last digit is deleted', () => {
        expect.hasAssertions();

        expect(applyAmountEdit('1', '', DOT_FORMAT, ',')).toBeNull();
    });
});
