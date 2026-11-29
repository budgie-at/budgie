import { useAtomValue } from '@effect/atom-react/Hooks';

import { isNumber } from '@rnw-community/shared';

import { decimalPlacesAtom } from '../../settings/constants/settings-atoms.constant';
import { DEFAULT_DECIMAL_PLACES } from '../constant/default-decimal-places.constant';
import { resolveDisplayDecimalPlaces } from '../utils/resolve-display-decimal-places.util';

import { useFormatDigits } from './use-format-digits.hook';

export const useDisplayFormatDigits = (minimumDecimalPlaces = 0) => {
    const decimalPlaces = Math.max(useAtomValue(decimalPlacesAtom), minimumDecimalPlaces);
    const formatSetting = useFormatDigits(decimalPlaces);
    const formatCents = useFormatDigits(DEFAULT_DECIMAL_PLACES);

    return (rawNumeric: string | number, symbol = '') => {
        const amount = isNumber(rawNumeric) ? rawNumeric : Number.parseFloat(rawNumeric);
        const format = resolveDisplayDecimalPlaces(amount, decimalPlaces) === decimalPlaces ? formatSetting : formatCents;

        return format(rawNumeric, symbol);
    };
};
