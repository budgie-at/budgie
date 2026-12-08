import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import { allocateSplitCorrections } from './allocate-split-corrections.util';

import type { ExpectedSplitAdjustmentInterface } from '../interface/expected-split-adjustment.interface';
import type { SplitMovementInterface } from '../interface/split-movement.interface';
import type { SplitType } from '../type/split.type';

export const expectSplitAdjustments = (
    splits: readonly SplitType[],
    movements: readonly SplitMovementInterface[],
    ownAdjustments: readonly SplitMovementInterface[],
    coveredUntil: string | null = null
): ExpectedSplitAdjustmentInterface[] => {
    const sorted = [...splits].sort((left, right) => left.eventDate.localeCompare(right.eventDate));
    const { recognised, shortfalls } = allocateSplitCorrections(sorted, movements, ownAdjustments);
    const isTradeSettledBefore = (split: SplitType) =>
        movements.every(movement => movement.day >= split.eventDate || movement.isPriceSettled);
    const isCorrectionCovered = (split: SplitType, index: number) => {
        const nextDay = sorted.at(index + 1)?.eventDate;
        const corrections = movements.filter(movement => movement.isAdjustment && movement.day >= split.eventDate);
        const hasUnstoredOwn = ownAdjustments.some(
            own => own.day < split.eventDate && !sorted.some(stored => stored.eventDate === own.day)
        );

        return (
            !(hasUnstoredOwn && isNotEmptyArray(corrections)) &&
            corrections.every(
                correction =>
                    (isDefined(nextDay) && correction.day >= nextDay) || !isDefined(coveredUntil) || correction.day <= coveredUntil
            )
        );
    };

    return sorted.map((split, index) => ({
        day: split.eventDate,
        units: shortfalls[index] ?? 0,
        isSettled:
            isTradeSettledBefore(split) &&
            isCorrectionCovered(split, index) &&
            sorted.every(
                later =>
                    later.eventDate <= split.eventDate ||
                    isTradeSettledBefore(later) ||
                    !recognised.some(adjustment => adjustment.day >= later.eventDate)
            )
    }));
};
