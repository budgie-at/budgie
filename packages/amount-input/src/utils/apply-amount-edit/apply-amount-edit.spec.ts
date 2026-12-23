import { describe, expect, it } from 'bun:test';

import { applyAmountEdit } from './apply-amount-edit.util';

const DOT_FORMAT = { decimalSeparator: '.', groupingSeparator: ',', keypadDecimalSeparator: '.', decimalPlaces: 2 };
const DOT_FORMAT_COMMA_KEYPAD = { ...DOT_FORMAT, keypadDecimalSeparator: ',' };
const COMMA_FORMAT = { decimalSeparator: ',', groupingSeparator: ' ', keypadDecimalSeparator: ',', decimalPlaces: 2 };
const COMMA_FORMAT_DOT_KEYPAD = { ...COMMA_FORMAT, keypadDecimalSeparator: '.' };
const COMMA_DOT_FORMAT = { decimalSeparator: ',', groupingSeparator: '.', keypadDecimalSeparator: ',', decimalPlaces: 2 };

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
            name: 'a keypad comma decimal in an English display',
            previous: '1,234',
            next: '1,234,',
            format: DOT_FORMAT_COMMA_KEYPAD,
            expected: { text: '1,234.', value: 1234, caret: 6 }
        },
        {
            name: 'a decimal digit after a keypad comma decimal in an English display',
            previous: '1,234.',
            next: '1,234.5',
            format: DOT_FORMAT_COMMA_KEYPAD,
            expected: { text: '1,234.5', value: 1234.5, caret: 7 }
        },
        {
            name: 'a keypad comma decimal inserted mid-value in an English display',
            previous: '1,234',
            next: '1,2,34',
            format: DOT_FORMAT_COMMA_KEYPAD,
            expected: { text: '12.34', value: 12.34, caret: 3 }
        },
        {
            name: 'a keypad dot decimal in a Ukrainian display',
            previous: '1 234',
            next: '1 234.',
            format: COMMA_FORMAT_DOT_KEYPAD,
            expected: { text: '1 234,', value: 1234, caret: 6 }
        },
        {
            name: 'a keypad comma decimal in a Ukrainian display',
            previous: '1 234',
            next: '1 234,5',
            format: COMMA_FORMAT,
            expected: { text: '1 234,5', value: 1234.5, caret: 7 }
        },
        {
            name: 'a pasted dot-decimal amount in an English display',
            previous: '',
            next: '1,234.56',
            format: DOT_FORMAT_COMMA_KEYPAD,
            expected: { text: '1,234.56', value: 1234.56, caret: 8 }
        },
        {
            name: 'a pasted comma-decimal amount in an English display',
            previous: '',
            next: '1.234,56',
            format: DOT_FORMAT_COMMA_KEYPAD,
            expected: { text: '1,234.56', value: 1234.56, caret: 8 }
        },
        {
            name: 'a pasted comma-grouped amount in an English display',
            previous: '',
            next: '1,234,567',
            format: DOT_FORMAT_COMMA_KEYPAD,
            expected: { text: '1,234,567', value: 1_234_567, caret: 9 }
        },
        {
            name: 'a pasted dot-decimal amount in a Ukrainian display',
            previous: '',
            next: '1,234.56',
            format: COMMA_FORMAT,
            expected: { text: '1 234,56', value: 1234.56, caret: 8 }
        },
        {
            name: 'a pasted comma-decimal amount in a Ukrainian display',
            previous: '',
            next: '1.234,56',
            format: COMMA_FORMAT,
            expected: { text: '1 234,56', value: 1234.56, caret: 8 }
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

    it.each([
        { name: 'a digit typed past the decimal places', previous: '1,234.56', next: '1,234.567', caret: 8 },
        { name: 'a digit typed inside a full fraction', previous: '1,234.56', next: '1,234.506', caret: 7 },
        { name: 'a decimal separator typed into the integer part', previous: '12,345', next: '1.2,345', caret: 1 }
    ])('rejects $name and keeps the previous value', ({ previous, next, caret }) => {
        expect.hasAssertions();

        expect(applyAmountEdit(previous, next, DOT_FORMAT, ',')).toStrictEqual({
            text: previous,
            value: Number(previous.replaceAll(',', '')),
            caret
        });
    });

    it.each([
        { name: 'a second dot typed after a fraction', previous: '12.5', next: '12.5.', format: DOT_FORMAT, value: 12.5, caret: 4 },
        { name: 'a second dot typed inside a fraction', previous: '12.34', next: '12.3.4', format: DOT_FORMAT, value: 12.34, caret: 4 },
        { name: 'a second dot typed into the integer part', previous: '12.34', next: '1.2.34', format: DOT_FORMAT, value: 12.34, caret: 1 },
        {
            name: 'a second dot typed after a grouped fraction',
            previous: '1,234.56',
            next: '1,234.56.',
            format: DOT_FORMAT,
            value: 1234.56,
            caret: 8
        },
        { name: 'a grouping comma typed after a fraction', previous: '12.5', next: '12.5,', format: DOT_FORMAT, value: 12.5, caret: 4 },
        {
            name: 'a keypad comma typed after a fraction in an English display',
            previous: '12.5',
            next: '12.5,',
            format: DOT_FORMAT_COMMA_KEYPAD,
            value: 12.5,
            caret: 4
        },
        {
            name: 'a keypad dot typed after a fraction in a Ukrainian display',
            previous: '12,5',
            next: '12,5.',
            format: COMMA_FORMAT_DOT_KEYPAD,
            value: 12.5,
            caret: 4
        },
        {
            name: 'a second comma typed after a fraction in a Ukrainian display',
            previous: '1 234,5',
            next: '1 234,5,',
            format: COMMA_FORMAT,
            value: 1234.5,
            caret: 7
        }
    ])('rejects $name', ({ previous, next, format, value, caret }) => {
        expect.hasAssertions();

        expect(applyAmountEdit(previous, next, format, format.groupingSeparator)).toStrictEqual({ text: previous, value, caret });
    });

    it('reads a pasted amount with a trailing second decimal mark as the amount before it', () => {
        expect.hasAssertions();

        expect(applyAmountEdit('', '12.5.', DOT_FORMAT, ',')).toStrictEqual({ text: '12.5', value: 12.5, caret: 4 });
    });

    it('truncates a pasted fraction longer than the decimal places', () => {
        expect.hasAssertions();

        expect(applyAmountEdit('', '1234.5678', DOT_FORMAT, ',')).toStrictEqual({ text: '1,234.56', value: 1234.56, caret: 8 });
    });

    it('returns null when the last digit is deleted', () => {
        expect.hasAssertions();

        expect(applyAmountEdit('1', '', DOT_FORMAT, ',')).toBeNull();
    });
});
