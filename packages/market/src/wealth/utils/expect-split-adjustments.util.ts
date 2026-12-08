import { isDefined } from '@rnw-community/shared';

import { allocateSplitCorrections } from './allocate-split-corrections.util';

import type { ExpectedSplitAdjustmentInterface } from '../interface/expected-split-adjustment.interface';
import type { SplitMovementInterface } from '../interface/split-movement.interface';
import type { SplitType } from '../type/split.type';

export const expectSplitAdjustments = (
    splits: readonly SplitType[],
    movements: readonly SplitMovementInterface[],
    ownAdjustments: readonly SplitMovementInterface[],
    coveredUntil: string | null
): ExpectedSplitAdjustmentInterface[] => {
    const sorted = [...splits].sort((left, right) => left.eventDate.localeCompare(right.eventDate));
    const { recognised, shortfalls } = allocateSplitCorrections(sorted, movements, ownAdjustments);
    const unstoredOwnDays = ownAdjustments.map(own => own.day).filter(day => !sorted.some(stored => stored.eventDate === day));
    const isTradeSettledBefore = (split: SplitType) =>
        movements.every(movement => movement.day >= split.eventDate || movement.isPriceSettled);
    const isCovered = (day: string) => isDefined(coveredUntil) && day <= coveredUntil;
    const isCorrectionCovered = (split: SplitType) =>
        movements.every(
            correction =>
                !correction.isAdjustment ||
                (!unstoredOwnDays.some(day => day <= correction.day) && (correction.day < split.eventDate || isCovered(correction.day)))
        );
    const isRecordedWithinCoverage = (split: SplitType) =>
        movements.every(
            movement =>
                movement.isAdjustment ||
                movement.day >= split.eventDate ||
                [movement.createdDay, movement.updatedDay].every(day => day < split.eventDate || isCovered(day))
        );
    const isBasisKnown = (split: SplitType) =>
        !unstoredOwnDays.some(day =>
            movements.some(
                movement =>
                    !movement.isAdjustment &&
                    (isDefined(movement.unitPrice) || movement.createdDay >= split.eventDate) &&
                    movement.day < day &&
                    movement.day < split.eventDate
            )
        );
    const isLocallySettled = (split: SplitType) =>
        isTradeSettledBefore(split) && isCorrectionCovered(split) && isBasisKnown(split) && isRecordedWithinCoverage(split);
    const settled = sorted.map(
        split =>
            isLocallySettled(split) &&
            sorted.every(
                later =>
                    later.eventDate <= split.eventDate ||
                    isLocallySettled(later) ||
                    !recognised.some(adjustment => adjustment.day >= later.eventDate)
            )
    );

    return sorted.map((split, index) => ({
        day: split.eventDate,
        units: shortfalls[index] ?? 0,
        isSettled: settled.slice(0, index + 1).every(Boolean)
    }));
};
