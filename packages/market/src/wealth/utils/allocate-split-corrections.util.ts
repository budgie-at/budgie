import { convertFromMicroUnits, convertToMicroUnits } from '@budgie/contracts';

import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import { sumNumbers } from '../../@generic/utils/sum-numbers.util';

import type { RecognisedSplitAdjustmentInterface } from '../interface/recognised-split-adjustment.interface';
import type { SplitAllocationInterface } from '../interface/split-allocation.interface';
import type { SplitMovementInterface } from '../interface/split-movement.interface';
import type { SplitType } from '../type/split.type';

const PRICE_TOLERANCE = 0.2;
const CASH_IN_LIEU_UNITS = 1;

const productOfSplits = (splits: readonly SplitType[]) => splits.reduce((product, split) => product * split.value, 1);

const resolveBasisCut = (movement: SplitMovementInterface, splits: readonly SplitType[]) => {
    const laterSplits = splits.filter(split => split.eventDate > movement.day).toReversed();
    const factorFrom = (cut: string | null) => productOfSplits(laterSplits.filter(split => isDefined(cut) && split.eventDate >= cut));
    const consistentCuts = [
        laterSplits.findLast(split => split.eventDate > movement.createdDay)?.eventDate ?? null,
        ...laterSplits.filter(split => split.eventDate <= movement.createdDay).map(split => split.eventDate)
    ];
    const { unitPrice, adjustedPrice } = movement;
    const matches =
        isDefined(unitPrice) && isDefined(adjustedPrice)
            ? [null, ...laterSplits.map(split => split.eventDate)].filter(
                  cut => Math.abs(unitPrice - adjustedPrice * factorFrom(cut)) <= PRICE_TOLERANCE * adjustedPrice * factorFrom(cut)
              )
            : [];

    const candidates = [matches.filter(cut => consistentCuts.includes(cut)), matches].find(isNotEmptyArray) ?? consistentCuts;

    return candidates.reduce((best, cut) => (movement.units * factorFrom(cut) < movement.units * factorFrom(best) ? cut : best));
};

const isPreSplitMovement = (movement: SplitMovementInterface, split: SplitType, splits: readonly SplitType[]) => {
    if (movement.day >= split.eventDate) {
        return false;
    }

    if (movement.isAdjustment) {
        return true;
    }

    const cut = resolveBasisCut(movement, splits);

    return isDefined(cut) && cut <= split.eventDate;
};

const findPostSplitBasisMovements = (movements: readonly SplitMovementInterface[], split: SplitType, splits: readonly SplitType[]) =>
    movements.filter(movement => movement.day < split.eventDate && !isPreSplitMovement(movement, split, splits));

const sumPostSplitBasisUnitsBeforeSplit = (movements: readonly SplitMovementInterface[], split: SplitType, splits: readonly SplitType[]) =>
    convertFromMicroUnits(
        sumNumbers(
            findPostSplitBasisMovements(movements, split, splits).map(movement => {
                const cut = resolveBasisCut(movement, splits);

                return convertToMicroUnits(
                    movement.units /
                        productOfSplits(
                            splits.filter(later => later.eventDate >= split.eventDate && (!isDefined(cut) || later.eventDate < cut))
                        )
                );
            })
        )
    );

const findWindowAdjustments = (movements: readonly SplitMovementInterface[], split: SplitType, nextDay: string | undefined) =>
    movements.filter(
        movement =>
            movement.isAdjustment &&
            movement.day >= split.eventDate &&
            (!isDefined(nextDay) || movement.day < nextDay) &&
            movement.units !== 0
    );

const isCashInLieu = (shortfall: number, expected: number) =>
    Math.abs(shortfall) < Math.min(convertToMicroUnits(CASH_IN_LIEU_UNITS), Math.abs(expected) / 2);

export const allocateSplitCorrections = (
    splits: readonly SplitType[],
    movements: readonly SplitMovementInterface[],
    ownAdjustments: readonly SplitMovementInterface[] = []
): SplitAllocationInterface => {
    const sorted = [...splits].sort((left, right) => left.eventDate.localeCompare(right.eventDate));
    const shortfalls: number[] = [];
    const expectations: number[] = [];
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
        const offsetUnits = Math.max(sumPostSplitBasisUnitsBeforeSplit(movements, split, sorted), 0);
        const expected = convertToMicroUnits(Math.max(heldUnits, -offsetUnits) * (split.value - 1));
        const recorded = findWindowAdjustments(movements, split, nextDay);

        shortfalls.push(expected);
        expectations.push(expected);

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

        for (const target of shortfalls.keys()) {
            if (
                [...allocations.values()].some(taken => taken[target] !== 0) &&
                isCashInLieu(shortfalls[target] ?? 0, expectations[target] ?? 0)
            ) {
                shortfalls[target] = 0;
            }
        }
    }

    const toRecognised = (isKept: (index: number) => boolean) =>
        [...allocations].flatMap(([adjustment, taken]): RecognisedSplitAdjustmentInterface[] => {
            const covered = sorted.flatMap((split, index) =>
                taken[index] === 0 || !isKept(index) ? [] : [{ split, units: taken[index] ?? 0 }]
            );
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
                              postSplitBasisEntries: findPostSplitBasisMovements(movements, split, sorted).map(movement => ({
                                  day: movement.day,
                                  units: movement.units
                              }))
                          }))
                      }
                  ]
                : [];
        });

    return {
        recognised: toRecognised(() => true),
        settledRecognised: toRecognised(index => shortfalls[index] === 0),
        shortfalls: shortfalls.map(shortfall => convertFromMicroUnits(shortfall) + 0)
    };
};
