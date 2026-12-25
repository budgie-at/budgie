import { describe, expect, it } from 'bun:test';

import { groupAmountText } from './group-amount-text.util';

describe('groupAmountText', () => {
    it.each([
        { name: 'empty text', text: '', decimalSeparator: '.', groupingSeparator: ',', expected: '' },
        { name: 'three digits without a separator', text: '123', decimalSeparator: '.', groupingSeparator: ',', expected: '123' },
        { name: 'four digits', text: '1234', decimalSeparator: '.', groupingSeparator: ',', expected: '1,234' },
        { name: 'seven digits', text: '1234567', decimalSeparator: '.', groupingSeparator: ',', expected: '1,234,567' },
        { name: 'six digits', text: '405000', decimalSeparator: ',', groupingSeparator: ' ', expected: '405 000' },
        { name: 'integer part only', text: '1234567,8912', decimalSeparator: ',', groupingSeparator: '.', expected: '1.234.567,8912' },
        { name: 'trailing decimal separator', text: '1234.', decimalSeparator: '.', groupingSeparator: ',', expected: '1,234.' },
        { name: 'fraction without integer digits', text: ',5', decimalSeparator: ',', groupingSeparator: ' ', expected: ',5' },
        { name: 'negative value', text: '-1234,5', decimalSeparator: ',', groupingSeparator: ' ', expected: '-1 234,5' },
        {
            name: 'comma decimals with a narrow space',
            text: '1234567,5',
            decimalSeparator: ',',
            groupingSeparator: '\u202F',
            expected: '1\u202F234\u202F567,5'
        },
        { name: 'nothing for an empty separator', text: '1234567', decimalSeparator: '.', groupingSeparator: '', expected: '1234567' }
    ])('groups $name', ({ text, decimalSeparator, groupingSeparator, expected }) => {
        expect.hasAssertions();

        expect(groupAmountText(text, decimalSeparator, groupingSeparator)).toBe(expected);
    });
});
