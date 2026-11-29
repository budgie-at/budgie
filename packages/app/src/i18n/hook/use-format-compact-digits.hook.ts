import { isNumber } from '@rnw-community/shared';

import { BILLION, HUNDRED_THOUSAND, MILLION, THOUSAND, TRILLION } from '../constant/compact-thresholds.constant';
import { useI18nContext } from '../context/i18n.context';
import { formatSymbolAmount } from '../utils/format-symbol-amount.util';
import { resolveDisplayDecimalPlaces } from '../utils/resolve-display-decimal-places.util';

const COMPACT_DIVISORS = [TRILLION, BILLION, MILLION, THOUSAND] as const;
const COMPACT_SUFFIX_BY_DIVISOR = new Map<number, string>([
    [THOUSAND, 'K'],
    [MILLION, 'M'],
    [BILLION, 'B'],
    [TRILLION, 'T']
]);

export const useFormatCompactDigits = (minimumCompactThreshold = HUNDRED_THOUSAND) => {
    const { intl } = useI18nContext();

    return (value: number, symbol = '') => {
        if (!isNumber(value)) {
            return '';
        }

        const absoluteValue = Math.abs(value);

        if (!Number.isFinite(value) || absoluteValue < minimumCompactThreshold) {
            return formatSymbolAmount(value, symbol, absolute => {
                const fractionDigits = resolveDisplayDecimalPlaces(absolute, 0);

                return intl.formatNumber(absolute, { minimumFractionDigits: fractionDigits, maximumFractionDigits: fractionDigits });
            });
        }

        const sign = value < 0 ? '-' : '';
        const initialCompactDivisor = COMPACT_DIVISORS.find(compactDivisor => absoluteValue >= compactDivisor) ?? THOUSAND;
        const roundedCompactValue = Math.round((absoluteValue / initialCompactDivisor) * 10) / 10;
        const compactDivisor =
            roundedCompactValue >= THOUSAND && initialCompactDivisor < TRILLION ? initialCompactDivisor * THOUSAND : initialCompactDivisor;
        const compactSuffix = COMPACT_SUFFIX_BY_DIVISOR.get(compactDivisor) ?? 'K';
        const maximumFractionDigits = compactSuffix === 'K' && minimumCompactThreshold >= HUNDRED_THOUSAND ? 0 : 1;
        const formatted = intl.formatNumber(absoluteValue / compactDivisor, { maximumFractionDigits });

        return `${sign}${symbol}${formatted}${compactSuffix}`;
    };
};
