import { groupAmountText, resolveGroupingSeparator } from '@budgie/amount-input';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLocales } from 'expo-localization';

import { useLocaleInfo } from '../../i18n/hook/use-locale-info.hook';
import { formatSymbolAmount } from '../../i18n/utils/format-symbol-amount.util';
import { decimalPlacesAtom } from '../../settings/constants/settings-atoms.constant';

import type { AmountFormatInterface } from '@budgie/amount-input';

export const useAmountFormat = (minimumDecimalPlaces: number, prefix = ''): AmountFormatInterface => {
    const localeInfo = useLocaleInfo();
    const [keypadLocale] = useLocales();
    const decimalSeparator = keypadLocale.decimalSeparator ?? localeInfo.decimalSeparator;
    const groupingSeparator = resolveGroupingSeparator(
        decimalSeparator,
        keypadLocale.digitGroupingSeparator ?? localeInfo.digitGroupingSeparator
    );
    const decimalPlaces = useAtomValue(decimalPlacesAtom);
    const visibleDecimalPlaces = Math.max(decimalPlaces, minimumDecimalPlaces);

    return {
        decimalSeparator,
        groupingSeparator,
        decimalPlaces: visibleDecimalPlaces,
        format: value =>
            formatSymbolAmount(value, prefix, absolute =>
                groupAmountText(absolute.toFixed(visibleDecimalPlaces).replace('.', decimalSeparator), decimalSeparator, groupingSeparator)
            )
    };
};
