import { isDefined } from '@rnw-community/shared';

import { productOfSplits } from './product-of-splits.util';

import type { SplitMovementInterface } from '../interface/split-movement.interface';
import type { SplitType } from '../type/split.type';

const PRICE_TOLERANCE = 0.2;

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
    const closest = candidates.reduce((best, candidate) =>
        Math.abs(unitPrice - candidate.price) < Math.abs(unitPrice - best.price) ? candidate : best
    );

    return Math.abs(unitPrice - closest.price) <= PRICE_TOLERANCE * closest.price ? closest : null;
};

export const isPreSplitMovement = (movement: SplitMovementInterface, split: SplitType, splits: readonly SplitType[]) => {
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
