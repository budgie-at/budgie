import { DEFAULT_DECIMAL_PLACES } from '../constant/default-decimal-places.constant';

const SMALLEST_VISIBLE_CENTS = 0.005;
const LARGEST_VISIBLE_CENTS = 0.995;

export const resolveDisplayDecimalPlaces = (amount: number, decimalPlaces: number) =>
    decimalPlaces < DEFAULT_DECIMAL_PLACES && Math.abs(amount) >= SMALLEST_VISIBLE_CENTS && Math.abs(amount) < LARGEST_VISIBLE_CENTS
        ? DEFAULT_DECIMAL_PLACES
        : decimalPlaces;
