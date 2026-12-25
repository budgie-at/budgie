import { describe, expect, it } from 'bun:test';

import { applyAmountEdit } from '../apply-amount-edit/apply-amount-edit.util';

import { removeSelectedText } from './remove-selected-text.util';

const DOT_FORMAT = { decimalSeparator: '.', groupingSeparator: ',', keypadDecimalSeparator: '.', decimalPlaces: 2 };

describe('removeSelectedText', () => {
    it('keeps the text around a collapsed caret', () => {
        expect.hasAssertions();

        expect(removeSelectedText('1,234', { start: 2, end: 2 })).toBe('1,234');
    });

    it('removes the selected range', () => {
        expect.hasAssertions();

        expect(removeSelectedText('1,234', { start: 1, end: 3 })).toBe('134');
    });

    it('lets a select-all paste of the same ungrouped digits keep every digit', () => {
        expect.hasAssertions();

        expect(applyAmountEdit(removeSelectedText('1,234', { start: 0, end: 5 }), '1234', DOT_FORMAT, ',')).toStrictEqual({
            text: '1,234',
            value: 1234,
            caret: 5
        });
    });
});
