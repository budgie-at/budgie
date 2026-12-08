import { convertFromMicroUnits, convertToMicroUnits } from '@budgie/contracts';

import { isDefined } from '@rnw-community/shared';

import { sumNumbers } from '../../@generic/utils/sum-numbers.util';

import type { RecognisedSplitAdjustmentInterface } from '../interface/recognised-split-adjustment.interface';
import type { SplitAllocationInterface } from '../interface/split-allocation.interface';
import type { SplitMovementInterface } from '../interface/split-movement.interface';
import type { SplitType } from '../type/split.type';

const PRICE_TOLERANCE = 0.2;
const UNIT_TOLERANCE = 0.01;
const CASH_IN_LIEU_UNITS = 1;

const productOfSplits = (splits: readonly SplitType[]) => splits.reduce((product, split) => product * split.value, 1);

const findPriceBasis = (movement: SplitMovementInterface, splits: readonly SplitType[], basisDay: string | null) => {
    if (!isDefined(movement.unitPrice) || !isDefined(movement.adjustedPrice)) {
        return null;
    }

    const { unitPrice, adjustedPrice } = movement;
    const candidates = [
        ...splits
            .filter(split => split.eventDate > movement.day && (!isDefined(basisDay) || split.eventDate <= basisDay))
            .map(split => ({
                basisDay: split.eventDate,
                price: adjustedPrice * productOfSplits(splits.filter(later => later.eventDate >= split.eventDate))
            })),
        {
            basisDay: null,
            price: adjustedPrice * productOfSplits(splits.filter(later => isDefined(basisDay) && later.eventDate > basisDay))
        }
    ];
    const matches = candidates.filter(candidate => Math.abs(unitPrice - candidate.price) <= PRICE_TOLERANCE * candidate.price);

    return matches.length === 1 ? (matches[0] ?? null) : null;
};

const isPreSplitMovement = (movement: SplitMovementInterface, split: SplitType, splits: readonly SplitType[]) => {
    if (movement.day >= split.eventDate) {
        return false;
    }

    if (movement.isAdjustment) {
        return true;
    }

    const isRecordedBeforeSplit = movement.createdDay < split.eventDate;
    const basis = findPriceBasis(movement, splits, isRecordedBeforeSplit ? null : movement.createdDay);
    const isPreSplitBasis = isDefined(basis?.basisDay) && basis.basisDay <= split.eventDate;

    if (isDefined(basis)) {
        return isPreSplitBasis;
    }

    return isRecordedBeforeSplit || movement.units * (split.value - 1) < 0;
};

const isCashInLieu = (shortfall: number, expected: number) =>
    Math.abs(shortfall) < Math.min(convertToMicroUnits(CASH_IN_LIEU_UNITS), Math.abs(expected) / 2) + UNIT_TOLERANCE * Math.abs(expected);

export const allocateSplitCorrections = (
    splits: readonly SplitType[],
    movements: readonly SplitMovementInterface[],
    ownAdjustments: readonly SplitMovementInterface[] = []
): SplitAllocationInterface => {
    const sorted = [...splits].sort((left, right) => left.eventDate.localeCompare(right.eventDate));
    const shortfalls: number[] = [];
    const allocations = new Map<SplitMovementInterface, number[]>();

    for (const [index, split] of sorted.entries()) {
        const nextDay = sorted.at(index + 1)?.eventDate;
        const heldUnits = convertFromMicroUnits(
            sumNumbers([
                ...movements
                    .filter(movement => isPreSplitMovement(movement, split, sorted))
                    .map(movement => convertToMicroUnits(movement.units)),
                ...ownAdjustments
                    .filter(own => own.day < split.eventDate && !sorted.some(stored => stored.eventDate === own.day))
                    .map(own => convertToMicroUnits(own.units)),
                ...shortfalls
            ])
        );
        const expected = heldUnits > 0 ? convertToMicroUnits(heldUnits * (split.value - 1)) : 0;
        const recorded = movements.filter(
            movement =>
                movement.isAdjustment &&
                movement.day >= split.eventDate &&
                (!isDefined(nextDay) || movement.day < nextDay) &&
                movement.units !== 0
        );

        shortfalls.push(expected);

        for (const adjustment of recorded) {
            const taken = sorted.map(() => 0);
            const direction = Math.sign(adjustment.units);
            let remaining = convertToMicroUnits(adjustment.units);

            for (let target = index; target >= 0; target -= 1) {
                const take = direction * Math.max(0, Math.min(direction * remaining, direction * (shortfalls[target] ?? 0)));

                taken[target] = take;
                shortfalls[target] = (shortfalls[target] ?? 0) - take;
                remaining -= take;
            }

            allocations.set(adjustment, taken);
        }

        if ([...allocations.values()].some(taken => taken[index] !== 0) && isCashInLieu(shortfalls[index] ?? 0, expected)) {
            shortfalls[index] = 0;
        }
    }

    const recognised = [...allocations].flatMap(([adjustment, taken]): RecognisedSplitAdjustmentInterface[] => {
        const covered = sorted.flatMap((split, index) => (taken[index] === 0 ? [] : [{ split, units: taken[index] ?? 0 }]));
        const latest = covered.at(-1);

        return isDefined(latest)
            ? [
                  {
                      entryId: adjustment.entryId,
                      day: adjustment.day,
                      splitDay: latest.split.eventDate,
                      ratio: productOfSplits(covered.map(({ split }) => split)),
                      units: convertFromMicroUnits(sumNumbers(covered.map(({ units }) => units))),
                      splits: covered.map(({ split, units }) => ({
                          eventDate: split.eventDate,
                          value: split.value,
                          units: convertFromMicroUnits(units),
                          postSplitBasisEntries: movements
                              .filter(movement => movement.day < split.eventDate && !isPreSplitMovement(movement, split, sorted))
                              .map(movement => ({ day: movement.day, units: movement.units }))
                      }))
                  }
              ]
            : [];
    });

    return { recognised, shortfalls: shortfalls.map(shortfall => convertFromMicroUnits(shortfall) + 0) };
};
