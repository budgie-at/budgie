import { convertFromMicroUnits, convertToMicroUnits } from '@budgie/contracts';

import { sumNumbers } from '../../@generic/utils/sum-numbers.util';

import { isPreSplitMovement } from './is-pre-split-movement.util';
import { recogniseSplitAdjustments } from './recognise-split-adjustments.util';

import type { ExpectedSplitAdjustmentInterface } from '../interface/expected-split-adjustment.interface';
import type { SplitMovementInterface } from '../interface/split-movement.interface';
import type { SplitType } from '../type/split.type';

export const expectSplitAdjustments = (
    splits: readonly SplitType[],
    movements: readonly SplitMovementInterface[],
    ownAdjustments: readonly SplitMovementInterface[]
) => {
    const sorted = [...splits].sort((left, right) => left.eventDate.localeCompare(right.eventDate));
    const recognised = recogniseSplitAdjustments(sorted, movements, ownAdjustments);
    const recordedDays = new Set(recognised.flatMap(adjustment => adjustment.splits.map(split => split.eventDate)));
    const expected: ExpectedSplitAdjustmentInterface[] = [];

    for (const split of sorted) {
        const heldUnits = convertFromMicroUnits(
            sumNumbers(
                [
                    ...movements
                        .filter(
                            movement =>
                                recognised.some(
                                    adjustment => adjustment.entryId === movement.entryId && adjustment.splitDay < split.eventDate
                                ) || isPreSplitMovement(movement, split, sorted)
                        )
                        .map(movement => movement.units),
                    ...expected.map(adjustment => adjustment.units)
                ].map(convertToMicroUnits)
            )
        );
        const isSettled = movements.every(movement => movement.day >= split.eventDate || movement.isPriceSettled);
        const units = recordedDays.has(split.eventDate) || heldUnits <= 0 ? 0 : heldUnits * (split.value - 1);

        expected.push({ day: split.eventDate, units, isSettled });
    }

    return expected;
};
