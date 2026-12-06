import { isDefined } from '@rnw-community/shared';

import { AmountSelectionSourceEnum } from '../../enum/amount-selection-source.enum';

import type { AmountSelectionActionInterface } from '../../interface/amount-selection-action.interface';
import type { AmountSelectionStateInterface } from '../../interface/amount-selection-state.interface';

export const reduceAmountSelection = (
    state: AmountSelectionStateInterface,
    { source, selection }: AmountSelectionActionInterface
): AmountSelectionStateInterface => {
    if (source === AmountSelectionSourceEnum.FORMATTER) {
        return { controlledSelection: selection, latestSelection: selection };
    }

    const isUnchanged =
        !isDefined(state.controlledSelection) &&
        state.latestSelection.start === selection.start &&
        state.latestSelection.end === selection.end;

    return isUnchanged ? state : { controlledSelection: null, latestSelection: selection };
};
