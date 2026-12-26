import { useWindowDimensions } from 'react-native';

import { useIsAmountProtected } from '../../@generic/hook/use-is-amount-protected.hook';
import { useProtectedAmountLabel } from '../../@generic/hook/use-protected-amount-label.hook';
import { HUNDRED_THOUSAND } from '../../i18n/constant/compact-thresholds.constant';
import { formatYieldCompactAmount } from '../utils/format-yield-compact-amount.util';

import { useFormatYieldNumber } from './use-format-yield-number.hook';
import { useYieldCompactSuffix } from './use-yield-compact-suffix.hook';

const YIELD_NARROW_WINDOW_WIDTH = 375;

export const useFormatYieldFigureAmount = (symbol: string, minimumDecimalPlaces = 0) => {
    const { width } = useWindowDimensions();
    const isAmountProtected = useIsAmountProtected();
    const formatAmount = useProtectedAmountLabel(minimumDecimalPlaces);
    const formatNumber = useFormatYieldNumber();
    const suffixOf = useYieldCompactSuffix();

    return (amount: number): string =>
        width <= YIELD_NARROW_WINDOW_WIDTH && !isAmountProtected && Math.abs(amount) >= HUNDRED_THOUSAND
            ? formatYieldCompactAmount(amount, symbol, formatNumber, suffixOf)
            : formatAmount(amount, symbol);
};
