import { describe, expect, it } from 'vitest';

import { AmountSelectionSourceEnum } from '../../enum/amount-selection-source.enum';
import { applyAmountEdit } from '../apply-amount-edit/apply-amount-edit.util';
import { removeSelectedText } from '../remove-selected-text/remove-selected-text.util';

import { reduceAmountSelection } from './reduce-amount-selection.util';

const DOT_FORMAT = { decimalSeparator: '.', groupingSeparator: ',', keypadDecimalSeparator: '.', decimalPlaces: 2 };
const INITIAL_STATE = { controlledSelection: null, latestSelection: { start: 0, end: 0 } };

const formatCaret = (caret: number) => ({ source: AmountSelectionSourceEnum.FORMATTER, selection: { start: caret, end: caret } });
const nativeSelection = (start: number, end: number) => ({ source: AmountSelectionSourceEnum.NATIVE, selection: { start, end } });

describe('reduceAmountSelection', () => {
    it('controls the caret the formatter placed', () => {
        expect.hasAssertions();

        expect(reduceAmountSelection(INITIAL_STATE, formatCaret(2))).toStrictEqual({
            controlledSelection: { start: 2, end: 2 },
            latestSelection: { start: 2, end: 2 }
        });
    });

    it('releases the controlled caret on the next native selection change', () => {
        expect.hasAssertions();

        expect(reduceAmountSelection(reduceAmountSelection(INITIAL_STATE, formatCaret(2)), nativeSelection(4, 4))).toStrictEqual({
            controlledSelection: null,
            latestSelection: { start: 4, end: 4 }
        });
    });

    it('keeps the native selection as the latest one after release', () => {
        expect.hasAssertions();

        const state = [formatCaret(2), nativeSelection(4, 4), nativeSelection(0, 6)].reduce(reduceAmountSelection, INITIAL_STATE);

        expect(state).toStrictEqual({ controlledSelection: null, latestSelection: { start: 0, end: 6 } });
    });

    it('returns the same state for a repeated native selection', () => {
        expect.hasAssertions();

        const state = { controlledSelection: null, latestSelection: { start: 3, end: 3 } };

        expect(reduceAmountSelection(state, nativeSelection(3, 3))).toBe(state);
    });

    it('replaces the whole value with a decimal typed after the user moved the caret and selected all', () => {
        expect.hasAssertions();

        const state = [formatCaret(2), nativeSelection(4, 4), nativeSelection(0, 6)].reduce(reduceAmountSelection, INITIAL_STATE);

        expect(applyAmountEdit(removeSelectedText('12,345', state.latestSelection), '.', DOT_FORMAT, ',')).toStrictEqual({
            text: '.',
            value: 0,
            caret: 1
        });
    });
});
