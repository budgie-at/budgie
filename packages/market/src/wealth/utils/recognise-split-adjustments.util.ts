import { convertFromMicroUnits, convertToMicroUnits } from '@budgie/contracts';

import { isDefined } from '@rnw-community/shared';

import { sumNumbers } from '../../@generic/utils/sum-numbers.util';

import { isPreSplitMovement } from './is-pre-split-movement.util';
import { productOfSplits } from './product-of-splits.util';

import type { RecognisedSplitAdjustmentInterface } from '../interface/recognised-split-adjustment.interface';
import type { SplitMovementInterface } from '../interface/split-movement.interface';
import type { SplitType } from '../type/split.type';

const UNIT_TOLERANCE = 0.01;
const UNIT_EPSILON = 0.000_001;

const matchesExpectedUnits = (units: number, expectedUnits: number) =>
    Math.sign(units) === Math.sign(expectedUnits) &&
    Math.abs(units - expectedUnits) <= UNIT_TOLERANCE * Math.abs(expectedUnits) + UNIT_EPSILON;

export const recogniseSplitAdjustments = (
    splits: readonly SplitType[],
    movements: readonly SplitMovementInterface[]
): RecognisedSplitAdjustmentInterface[] => {
    const sorted = [...splits].sort((left, right) => left.eventDate.localeCompare(right.eventDate));
    const recognised: RecognisedSplitAdjustmentInterface[] = [];
    const isRecognised = (movement: SplitMovementInterface) => recognised.some(existing => existing.entryId === movement.entryId);
    const isHeld = (movement: SplitMovementInterface, split: SplitType) =>
        isRecognised(movement) || isPreSplitMovement(movement, split, sorted);
    const splitCorrections = (group: readonly SplitType[]) =>
        group.map((split, index) =>
            convertFromMicroUnits(
                sumNumbers(
                    movements
                        .filter(movement => isHeld(movement, split))
                        .map(
                            movement =>
                                convertToMicroUnits(movement.units) *
                                productOfSplits(group.slice(0, index).filter(earlier => isHeld(movement, earlier))) *
                                (split.value - 1)
                        )
                )
            )
        );
    let pendingIndex: number | null = null;

    for (const [index, split] of sorted.entries()) {
        const firstPendingIndex: number = pendingIndex ?? index;
        const groups = firstPendingIndex === index ? [[split]] : [sorted.slice(firstPendingIndex, index + 1), [split]];
        const match = groups
            .map(group => {
                const corrections = splitCorrections(group);
                const expected = sumNumbers(corrections);
                const adjustment = movements
                    .filter(
                        movement =>
                            movement.isAdjustment &&
                            movement.day >= split.eventDate &&
                            !isRecognised(movement) &&
                            matchesExpectedUnits(movement.units, expected)
                    )
                    .sort((left, right) => Math.abs(left.units - expected) - Math.abs(right.units - expected))
                    .at(0);

                return isDefined(adjustment) && expected !== 0 ? { adjustment, group, corrections } : null;
            })
            .find(isDefined);

        if (isDefined(match)) {
            recognised.push({
                entryId: match.adjustment.entryId,
                day: match.adjustment.day,
                splitDay: split.eventDate,
                ratio: productOfSplits(match.group),
                units: match.adjustment.units,
                splits: match.group.map((groupSplit, index) => ({
                    eventDate: groupSplit.eventDate,
                    value: groupSplit.value,
                    units: match.corrections[index] ?? 0,
                    postSplitBasisEntries: movements
                        .filter(movement => movement.day < groupSplit.eventDate && !isHeld(movement, groupSplit))
                        .map(movement => ({ day: movement.day, units: movement.units }))
                }))
            });
        }

        pendingIndex =
            isDefined(match) || sumNumbers(splitCorrections([sorted[firstPendingIndex] ?? split])) === 0 ? null : firstPendingIndex;
    }

    return recognised;
};
