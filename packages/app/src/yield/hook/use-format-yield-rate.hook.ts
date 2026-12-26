import { isPositiveNumber } from '@rnw-community/shared';

import { useI18nContext } from '../../i18n/context/i18n.context';

const RATE_FRACTION_DIGITS = 1;
const SMALLEST_SHOWN_RATE = 0.001;

export const useFormatYieldRate = () => {
    const { intl } = useI18nContext();

    const formatPercent = (rate: number) =>
        intl.formatNumber(rate, {
            style: 'percent',
            minimumFractionDigits: RATE_FRACTION_DIGITS,
            maximumFractionDigits: RATE_FRACTION_DIGITS
        });

    return (rate: number) =>
        isPositiveNumber(rate) && rate < SMALLEST_SHOWN_RATE ? `<${formatPercent(SMALLEST_SHOWN_RATE)}` : formatPercent(rate);
};
