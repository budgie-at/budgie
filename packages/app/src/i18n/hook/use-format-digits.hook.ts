import { formatDigits } from '../../@generic/utils/format-digits.util';
import { useI18nContext } from '../context/i18n.context';

export const useFormatDigits = (minimumDecimalPlaces: number, maximumDecimalPlaces = minimumDecimalPlaces) => {
    const { intl } = useI18nContext();
    const fractionDigits =
        minimumDecimalPlaces === maximumDecimalPlaces ? minimumDecimalPlaces : ([minimumDecimalPlaces, maximumDecimalPlaces] as const);

    return (rawNumeric: string | number, symbol = '') => formatDigits(intl, rawNumeric, symbol, fractionDigits);
};
