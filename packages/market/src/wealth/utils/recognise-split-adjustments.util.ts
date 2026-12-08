import { convertFromMicroUnits, convertToMicroUnits } from '@budgie/contracts';

import { isDefined } from '@rnw-community/shared';

import { sumNumbers } from '../../@generic/utils/sum-numbers.util';

import { isPreSplitMovement } from './is-pre-split-movement.util';
import { productOfSplits } from './product-of-splits.util';

import type { RecognisedSplitAdjustmentInterface } from '../interface/recognised-split-adjustment.interface';
import type { SplitMovementInterface } from '../interface/split-movement.interface';
import type { SplitType } from '../type/split.type';

const UNIT_TOLERANCE = 0.01;
const CASH_IN_LIEU_UNITS = 1;

const matchesExpectedUnits = (units: number, expectedUnits: number) =>
    Math.sign(units) === Math.sign(expectedUnits) &&
    Math.abs(units - expectedUnits) < Math.min(CASH_IN_LIEU_UNITS, Math.abs(expectedUnits) / 2) + UNIT_TOLERANCE * Math.abs(expectedUnits);

export const recogniseSplitAdjustments = (
    splits: readonly SplitType[],
    movements: readonly SplitMovementInterface[],
    ownAdjustments: readonly SplitMovementInterface[] = []
): RecognisedSplitAdjustmentInterface[] => {
    const sorted = [...splits].sort((left, right) => left.eventDate.localeCompare(right.eventDate));
    const recognised: RecognisedSplitAdjustmentInterface[] = [];
    const isRecognised = (movement: SplitMovementInterface) => recognised.some(existing => existing.entryId === movement.entryId);
    const isHeld = (movement: SplitMovementInterface, split: SplitType) =>
        isRecognised(movement) || isPreSplitMovement(movement, split, sorted);
    const heldCandidates = (group: readonly SplitType[], knownAt: number) => {
        const correctedDays = new Set([
            ...recognised.flatMap(adjustment => adjustment.splits.map(split => split.eventDate)),
            ...group.map(split => split.eventDate)
        ]);

        return [
            ...movements.filter(movement => movement.createdAt <= knownAt),
            ...ownAdjustments
                .filter(adjustment => adjustment.createdAt <= knownAt && !correctedDays.has(adjustment.day))
                .map(adjustment => ({ ...adjustment, isAdjustment: false, createdDay: adjustment.day, unitPrice: null }))
        ];
    };
    const splitCorrections = (group: readonly SplitType[], knownAt: number) =>
        group.map((split, index) =>
            convertFromMicroUnits(
                sumNumbers(
                    heldCandidates(group, knownAt)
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
        const candidates = movements.filter(
            movement => movement.isAdjustment && movement.day >= split.eventDate && !isRecognised(movement)
        );
        const matchKnownAt = (knownAtOf: (adjustment: SplitMovementInterface) => number) =>
            groups
                .map(group =>
                    candidates
                        .map(adjustment => {
                            const corrections = splitCorrections(group, knownAtOf(adjustment));

                            return { adjustment, group, corrections, distance: Math.abs(adjustment.units - sumNumbers(corrections)) };
                        })
                        .filter(candidate => matchesExpectedUnits(candidate.adjustment.units, sumNumbers(candidate.corrections)))
                        .sort((left, right) => left.distance - right.distance)
                        .at(0)
                )
                .find(isDefined);
        const match = matchKnownAt(adjustment => adjustment.createdAt) ?? matchKnownAt(() => Number.POSITIVE_INFINITY);

        if (isDefined(match)) {
            recognised.push({
                entryId: match.adjustment.entryId,
                day: match.adjustment.day,
                splitDay: split.eventDate,
                ratio: productOfSplits(match.group),
                units: match.adjustment.units,
                splits: match.group.map((groupSplit, groupIndex) => ({
                    eventDate: groupSplit.eventDate,
                    value: groupSplit.value,
                    units: match.corrections[groupIndex] ?? 0,
                    postSplitBasisEntries: movements
                        .filter(movement => movement.day < groupSplit.eventDate && !isHeld(movement, groupSplit))
                        .map(movement => ({ day: movement.day, units: movement.units }))
                }))
            });
        }

        pendingIndex =
            isDefined(match) || sumNumbers(splitCorrections([sorted[firstPendingIndex] ?? split], Number.POSITIVE_INFINITY)) === 0
                ? null
                : firstPendingIndex;
    }

    return recognised;
};
