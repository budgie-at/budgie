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
    const recordedSplits = recognised.flatMap(adjustment => adjustment.splits.map(split => ({ ...split, splitDay: adjustment.splitDay })));
    const expected: ExpectedSplitAdjustmentInterface[] = [];
    const isTradeSettledBefore = (split: SplitType) =>
        movements.every(movement => movement.day >= split.eventDate || movement.isPriceSettled);
    const hasUnrecognisedAdjustmentFrom = (split: SplitType) =>
        movements.some(
            movement =>
                movement.isAdjustment &&
                movement.day >= split.eventDate &&
                !recognised.some(adjustment => adjustment.entryId === movement.entryId)
        );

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
                    ...recordedSplits
                        .filter(recorded => recorded.eventDate < split.eventDate && recorded.splitDay >= split.eventDate)
                        .map(recorded => recorded.units),
                    ...expected.map(adjustment => adjustment.units)
                ].map(convertToMicroUnits)
            )
        );
        const fullUnits = heldUnits > 0 ? convertToMicroUnits(heldUnits * (split.value - 1)) : 0;
        const recordedUnits = convertToMicroUnits(recordedSplits.find(recorded => recorded.eventDate === split.eventDate)?.units ?? 0);
        const missingUnits = fullUnits - recordedUnits;
        const isSettled =
            isTradeSettledBefore(split) &&
            sorted.every(
                later => later.eventDate <= split.eventDate || isTradeSettledBefore(later) || !hasUnrecognisedAdjustmentFrom(later)
            );

        expected.push({
            day: split.eventDate,
            units: missingUnits * (split.value - 1) > 0 ? convertFromMicroUnits(missingUnits) : 0,
            isSettled
        });
    }

    return expected;
};
