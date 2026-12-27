import { IntlShape } from '@formatjs/intl';

import { isNotEmptyString, isNumber } from '@rnw-community/shared';

import { formatSymbolAmount } from '../../i18n/utils/format-symbol-amount.util';
import { roundHalfExpand } from '../../market-data/utils/round-half-expand.util';

export const formatDigits = (
    intl: IntlShape,
    rawNumeric: string | number,
    symbol = '',
    fractionDigits: number | readonly [number, number] = 0
): string => {
    if (!isNumber(rawNumeric) && !isNotEmptyString(rawNumeric)) {
        return '';
    }

    const numericValue = isNumber(rawNumeric) ? rawNumeric : Number.parseFloat(rawNumeric);

    if (Number.isNaN(numericValue)) {
        return '';
    }

    const minimumFractionDigits = isNumber(fractionDigits) ? fractionDigits : fractionDigits[0];
    const maximumFractionDigits = isNumber(fractionDigits) ? fractionDigits : fractionDigits[1];

    return formatSymbolAmount(numericValue, symbol, absolute =>
        intl.formatNumber(roundHalfExpand(absolute, maximumFractionDigits), {
            style: 'decimal',
            minimumFractionDigits,
            maximumFractionDigits
        })
    );
};
