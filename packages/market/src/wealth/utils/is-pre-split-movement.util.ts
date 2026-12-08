import { isDefined } from '@rnw-community/shared';

import { productOfSplits } from './product-of-splits.util';

import type { SplitMovementInterface } from '../interface/split-movement.interface';
import type { SplitType } from '../type/split.type';

const PRICE_TOLERANCE = 0.2;

const findPriceBasisDay = (movement: SplitMovementInterface, splits: readonly SplitType[]) => {
    if (!isDefined(movement.unitPrice) || !isDefined(movement.adjustedPrice)) {
        return null;
    }

    const { unitPrice, adjustedPrice } = movement;
    const candidates = [
        ...splits
            .filter(split => split.eventDate > movement.day && split.eventDate <= movement.createdDay)
            .map(split => ({
                basisDay: split.eventDate,
                price: adjustedPrice * productOfSplits(splits.filter(later => later.eventDate >= split.eventDate))
            })),
        { basisDay: null, price: adjustedPrice * productOfSplits(splits.filter(later => later.eventDate > movement.createdDay)) }
    ];
    const closest = candidates.reduce((best, candidate) =>
        Math.abs(unitPrice - candidate.price) < Math.abs(unitPrice - best.price) ? candidate : best
    );

    return Math.abs(unitPrice - closest.price) <= PRICE_TOLERANCE * closest.price ? closest.basisDay : null;
};

export const isPreSplitMovement = (movement: SplitMovementInterface, split: SplitType, splits: readonly SplitType[]) => {
    if (movement.day >= split.eventDate) {
        return false;
    }

    if (movement.createdDay < split.eventDate) {
        return true;
    }

    const basisDay = findPriceBasisDay(movement, splits);

    return isDefined(basisDay) && basisDay <= split.eventDate;
};
