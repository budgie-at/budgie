import { isDefined } from '@rnw-community/shared';

import { sumNumbers } from '../../@generic/utils/sum-numbers.util';

import type { RecognisedSplitAdjustmentInterface } from '../interface/recognised-split-adjustment.interface';
import type { SplitMovementInterface } from '../interface/split-movement.interface';
import type { InstrumentMarketEventEntityInterface } from '@budgie/contracts';

const PRICE_TOLERANCE = 0.2;
const UNIT_TOLERANCE = 0.01;
const WHOLE_UNIT = 1;

const isOnUnadjustedBasis = (movement: SplitMovementInterface, ratio: number) => {
    if (!isDefined(movement.unitPrice) || !isDefined(movement.adjustedPrice)) {
        return false;
    }

    const unadjustedGap = Math.abs(movement.unitPrice - movement.adjustedPrice * ratio);

    return (
        unadjustedGap <= PRICE_TOLERANCE * movement.adjustedPrice * ratio &&
        unadjustedGap < Math.abs(movement.unitPrice - movement.adjustedPrice)
    );
};

const isPreSplitUnit = (movement: SplitMovementInterface, split: Pick<InstrumentMarketEventEntityInterface, 'eventDate' | 'value'>) =>
    movement.day < split.eventDate && (movement.createdDay < split.eventDate || isOnUnadjustedBasis(movement, split.value));

const matchesExpectedUnits = (units: number, expectedUnits: number) => {
    const gap = Math.abs(units - expectedUnits);

    return gap < WHOLE_UNIT || gap <= UNIT_TOLERANCE * Math.abs(expectedUnits);
};

export const recogniseSplitAdjustments = (
    splits: readonly Pick<InstrumentMarketEventEntityInterface, 'eventDate' | 'value'>[],
    movements: readonly SplitMovementInterface[]
): RecognisedSplitAdjustmentInterface[] =>
    [...splits]
        .sort((left, right) => left.eventDate.localeCompare(right.eventDate))
        .reduce<RecognisedSplitAdjustmentInterface[]>((recognised, split, index, sorted) => {
            const nextSplitDay = sorted[index + 1]?.eventDate;
            const expectedUnits =
                sumNumbers(movements.filter(movement => isPreSplitUnit(movement, split)).map(movement => movement.units)) *
                (split.value - 1);
            const adjustment = movements.find(
                movement =>
                    movement.isAdjustment &&
                    movement.day >= split.eventDate &&
                    (!isDefined(nextSplitDay) || movement.day < nextSplitDay) &&
                    !recognised.some(existing => existing.entryId === movement.entryId) &&
                    matchesExpectedUnits(movement.units, expectedUnits)
            );

            if (isDefined(adjustment) && expectedUnits !== 0) {
                recognised.push({ entryId: adjustment.entryId, day: adjustment.day, splitDay: split.eventDate, ratio: split.value });
            }

            return recognised;
        }, []);
