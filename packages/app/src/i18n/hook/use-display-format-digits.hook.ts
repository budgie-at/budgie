import { useAtomValue } from '@effect/atom-react/Hooks';

import { isNumber } from '@rnw-community/shared';

import { formatDigits } from '../../@generic/utils/format-digits.util';
import { decimalPlacesAtom } from '../../settings/constants/settings-atoms.constant';
import { useI18nContext } from '../context/i18n.context';
import { resolveDisplayDecimalPlaces } from '../utils/resolve-display-decimal-places.util';

export const useDisplayFormatDigits = (minimumDecimalPlaces = 0) => {
    const { intl } = useI18nContext();
    const decimalPlaces = Math.max(useAtomValue(decimalPlacesAtom), minimumDecimalPlaces);

    return (rawNumeric: string | number, symbol = '') => {
        const amount = isNumber(rawNumeric) ? rawNumeric : Number.parseFloat(rawNumeric);
        const resolvedDecimalPlaces = resolveDisplayDecimalPlaces(amount, decimalPlaces);

        return formatDigits(intl, rawNumeric, symbol, resolvedDecimalPlaces);
    };
};
