import { allocateSplitCorrections } from './allocate-split-corrections.util';

import type { ExpectedSplitAdjustmentInterface } from '../interface/expected-split-adjustment.interface';
import type { SplitMovementInterface } from '../interface/split-movement.interface';
import type { SplitType } from '../type/split.type';

export const expectSplitAdjustments = (
    splits: readonly SplitType[],
    movements: readonly SplitMovementInterface[],
    ownAdjustments: readonly SplitMovementInterface[]
): ExpectedSplitAdjustmentInterface[] => {
    const sorted = [...splits].sort((left, right) => left.eventDate.localeCompare(right.eventDate));
    const { recognised, shortfalls } = allocateSplitCorrections(sorted, movements, ownAdjustments);
    const isTradeSettledBefore = (split: SplitType) =>
        movements.every(movement => movement.day >= split.eventDate || movement.isPriceSettled);

    return sorted.map((split, index) => ({
        day: split.eventDate,
        units: shortfalls[index] ?? 0,
        isSettled:
            isTradeSettledBefore(split) &&
            sorted.every(
                later =>
                    later.eventDate <= split.eventDate ||
                    isTradeSettledBefore(later) ||
                    !recognised.some(adjustment => adjustment.day >= later.eventDate)
            )
    }));
};
