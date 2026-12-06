import { describe, expect, it } from 'vitest';

import { AmountSelectionSourceEnum } from '../../enum/amount-selection-source.enum';
import { applyAmountEdit } from '../apply-amount-edit/apply-amount-edit.util';
import { removeSelectedText } from '../remove-selected-text/remove-selected-text.util';

import { reduceAmountSelection } from './reduce-amount-selection.util';

const DOT_FORMAT = { decimalSeparator: '.', groupingSeparator: ',', keypadDecimalSeparator: '.', decimalPlaces: 2 };
const INITIAL_STATE = { controlledSelection: null, rawCaret: null };

const formatCaret = (caret: number, rawCaret: number | null) => ({
    source: AmountSelectionSourceEnum.FORMATTER,
    selection: { start: caret, end: caret },
    rawCaret
});
const nativeSelection = (start: number, end: number) => ({ source: AmountSelectionSourceEnum.NATIVE, selection: { start, end } });

describe('reduceAmountSelection', () => {
    it('controls the caret the formatter placed and remembers the raw caret', () => {
        expect.hasAssertions();

        expect(reduceAmountSelection(INITIAL_STATE, formatCaret(2, 3))).toStrictEqual({
            controlledSelection: { start: 2, end: 2 },
            rawCaret: 3
        });
    });

    it('keeps the formatter caret on the native echo of the raw edit', () => {
        expect.hasAssertions();

        expect(reduceAmountSelection(reduceAmountSelection(INITIAL_STATE, formatCaret(2, 3)), nativeSelection(3, 3))).toStrictEqual({
            controlledSelection: { start: 2, end: 2 },
            rawCaret: null
        });
    });

    it('releases the controlled caret on a second native event after the echo', () => {
        expect.hasAssertions();

        const state = [formatCaret(2, 3), nativeSelection(3, 3), nativeSelection(3, 3)].reduce(reduceAmountSelection, INITIAL_STATE);

        expect(state).toStrictEqual(INITIAL_STATE);
    });

    it('releases the controlled caret on a native event at a different caret', () => {
        expect.hasAssertions();

        expect(reduceAmountSelection(reduceAmountSelection(INITIAL_STATE, formatCaret(2, 3)), nativeSelection(4, 4))).toStrictEqual(
            INITIAL_STATE
        );
    });

    it('releases a focus selection on any native event', () => {
        expect.hasAssertions();

        expect(reduceAmountSelection(reduceAmountSelection(INITIAL_STATE, formatCaret(5, null)), nativeSelection(5, 5))).toStrictEqual(
            INITIAL_STATE
        );
    });

    it('returns the same state when a native event arrives with nothing controlled', () => {
        expect.hasAssertions();

        expect(reduceAmountSelection(INITIAL_STATE, nativeSelection(3, 3))).toBe(INITIAL_STATE);
    });

    it('replaces the whole value with a decimal typed after the user selected all', () => {
        expect.hasAssertions();

        expect(applyAmountEdit(removeSelectedText('12,345', { start: 0, end: 6 }), '.', DOT_FORMAT, ',')).toStrictEqual({
            text: '.',
            value: 0,
            caret: 1
        });
    });
});
