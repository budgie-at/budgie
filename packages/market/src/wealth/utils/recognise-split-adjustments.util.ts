import { convertFromMicroUnits, convertToMicroUnits } from '@budgie/contracts';

import { isDefined } from '@rnw-community/shared';

import { sumNumbers } from '../../@generic/utils/sum-numbers.util';

import type { RecognisedSplitAdjustmentInterface } from '../interface/recognised-split-adjustment.interface';
import type { SplitMovementInterface } from '../interface/split-movement.interface';
import type { InstrumentMarketEventEntityInterface } from '@budgie/contracts';

type SplitType = Pick<InstrumentMarketEventEntityInterface, 'eventDate' | 'value'>;

const PRICE_TOLERANCE = 0.2;
const UNIT_TOLERANCE = 0.01;
const UNIT_EPSILON = 0.000_001;

const productOf = (splits: readonly SplitType[]) => splits.reduce((product, split) => product * split.value, 1);

const isOnUnadjustedBasis = (movement: SplitMovementInterface, splits: readonly SplitType[]) => {
    if (!isDefined(movement.unitPrice) || !isDefined(movement.adjustedPrice)) {
        return false;
    }

    const unadjustedPrice = movement.adjustedPrice * productOf(splits.filter(split => split.eventDate > movement.day));
    const unadjustedGap = Math.abs(movement.unitPrice - unadjustedPrice);

    return unadjustedGap <= PRICE_TOLERANCE * unadjustedPrice && unadjustedGap < Math.abs(movement.unitPrice - movement.adjustedPrice);
};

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
    const preSplitUnits = (split: SplitType) =>
        convertFromMicroUnits(
            sumNumbers(
                movements
                    .filter(
                        movement =>
                            isRecognised(movement) ||
                            (movement.day < split.eventDate &&
                                (movement.createdDay < split.eventDate || isOnUnadjustedBasis(movement, sorted)))
                    )
                    .map(movement => convertToMicroUnits(movement.units))
            )
        );
    let pendingIndex: number | null = null;

    for (const [index, split] of sorted.entries()) {
        const firstPendingIndex: number = pendingIndex ?? index;
        const groups = firstPendingIndex === index ? [[split]] : [sorted.slice(firstPendingIndex, index + 1), [split]];
        const match = groups
            .map(group => {
                const ratio = productOf(group);
                const expectedUnits = preSplitUnits(group[0] ?? split) * (ratio - 1);
                const adjustment = movements
                    .filter(
                        movement =>
                            movement.isAdjustment &&
                            movement.day >= split.eventDate &&
                            !isRecognised(movement) &&
                            matchesExpectedUnits(movement.units, expectedUnits)
                    )
                    .sort((left, right) => Math.abs(left.units - expectedUnits) - Math.abs(right.units - expectedUnits))
                    .at(0);

                return isDefined(adjustment) && expectedUnits !== 0 ? { adjustment, ratio } : null;
            })
            .find(isDefined);

        if (isDefined(match)) {
            recognised.push({
                entryId: match.adjustment.entryId,
                day: match.adjustment.day,
                splitDay: split.eventDate,
                ratio: match.ratio,
                units: match.adjustment.units,
                postSplitBasisEntries: movements
                    .filter(
                        movement =>
                            movement.day < split.eventDate &&
                            movement.createdDay >= split.eventDate &&
                            !isRecognised(movement) &&
                            !isOnUnadjustedBasis(movement, sorted)
                    )
                    .map(movement => ({ day: movement.day, units: movement.units }))
            });
        }

        pendingIndex = isDefined(match) || preSplitUnits(sorted[firstPendingIndex] ?? split) === 0 ? null : firstPendingIndex;
    }

    return recognised;
};
