import { isDefined } from '@rnw-community/shared';

import { AmountSelectionSourceEnum } from '../../enum/amount-selection-source.enum';

import type { AmountSelectionActionInterface } from '../../interface/amount-selection-action.interface';
import type { AmountSelectionStateInterface } from '../../interface/amount-selection-state.interface';

export const reduceAmountSelection = (
    state: AmountSelectionStateInterface,
    { source, selection, rawCaret = null }: AmountSelectionActionInterface
): AmountSelectionStateInterface => {
    if (source === AmountSelectionSourceEnum.FORMATTER) {
        return { controlledSelection: selection, rawCaret };
    }

    const isRawEcho =
        isDefined(state.controlledSelection) &&
        isDefined(state.rawCaret) &&
        selection.start === state.rawCaret &&
        selection.end === state.rawCaret;

    if (isRawEcho) {
        return { controlledSelection: state.controlledSelection, rawCaret: null };
    }

    return isDefined(state.controlledSelection) || isDefined(state.rawCaret) ? { controlledSelection: null, rawCaret: null } : state;
};
