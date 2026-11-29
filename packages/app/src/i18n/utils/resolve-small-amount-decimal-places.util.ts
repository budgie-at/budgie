import { isPositiveNumber } from '@rnw-community/shared';

import { DEFAULT_DECIMAL_PLACES } from '../constant/default-decimal-places.constant';

const CENT_SCALE_LIMIT = 10;

export const resolveSmallAmountDecimalPlaces = (amount: number | undefined) =>
    isPositiveNumber(amount) && amount < CENT_SCALE_LIMIT ? DEFAULT_DECIMAL_PLACES : 0;
