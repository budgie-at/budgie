import { InstrumentTypeEnum } from '@budgie/contracts';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { plural } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';

import { isNotEmptyString } from '@rnw-community/shared';

import { MICRO_UNIT_DECIMAL_PLACES } from '../../@generic/constant/micro-unit-decimal-places.constant';
import { formatDigits } from '../../@generic/utils/format-digits.util';
import { isListedSecurityType } from '../../instrument/utils/is-listed-security-type.util';
import { decimalPlacesAtom } from '../../settings/constants/settings-atoms.constant';
import { useI18nContext } from '../context/i18n.context';
import { resolveDisplayDecimalPlaces } from '../utils/resolve-display-decimal-places.util';

const MICRO_UNIT_FRACTION_DIGITS = [0, MICRO_UNIT_DECIMAL_PLACES] as const;

export const useFormatInstrumentAmount = () => {
    const { intl } = useI18nContext();
    const decimalPlaces = useAtomValue(decimalPlacesAtom);
    const { t } = useLingui();

    return (amount: number, symbol: string, instrumentType: InstrumentTypeEnum | null) => {
        if (instrumentType === InstrumentTypeEnum.FUND) {
            const count = formatDigits(intl, amount, '', MICRO_UNIT_FRACTION_DIGITS);
            const absoluteQuantity = Math.abs(amount);

            return t({ message: plural(absoluteQuantity, { one: `${count} certificate`, other: `${count} certificates` }) });
        }

        if (instrumentType !== InstrumentTypeEnum.CRYPTO && !isListedSecurityType(instrumentType)) {
            return formatDigits(intl, amount, symbol, resolveDisplayDecimalPlaces(amount, decimalPlaces));
        }

        const formatted = formatDigits(intl, amount, '', MICRO_UNIT_FRACTION_DIGITS);

        return isNotEmptyString(symbol) ? `${formatted} ${symbol}` : formatted;
    };
};
