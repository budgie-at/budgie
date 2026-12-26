import { convertFromMicroUnits } from '@budgie/contracts';
import { useAtomValue } from '@effect/atom-react/Hooks';

import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import { useProtectedAmountLabel } from '../../@generic/hook/use-protected-amount-label.hook';
import { DEFAULT_DECIMAL_PLACES } from '../../i18n/constant/default-decimal-places.constant';
import { useFormatInstrumentAmount } from '../../i18n/hook/use-format-instrument-amount.hook';
import { resolveSmallAmountDecimalPlaces } from '../../i18n/utils/resolve-small-amount-decimal-places.util';
import { defaultInstrumentAtom } from '../../settings/constants/settings-atoms.constant';
import { getYieldPayoutEntry } from '../utils/get-yield-payout-entry.util';

import { useYieldAmountLabel } from './use-yield-amount-label.hook';

import type { TransactionWithRelationsEntityInterface } from '@budgie/contracts';

const MINUS = '−';

export const useFormatYieldPayoutAmount = (isNative: boolean) => {
    const formatAmount = useYieldAmountLabel();
    const formatSmallAmount = useProtectedAmountLabel(DEFAULT_DECIMAL_PLACES);
    const formatInstrumentAmount = useFormatInstrumentAmount();
    const { symbol } = useAtomValue(defaultInstrumentAtom);

    return (
        transaction: TransactionWithRelationsEntityInterface,
        isTax: boolean,
        siblings: readonly TransactionWithRelationsEntityInterface[] = []
    ): string => {
        const entry = getYieldPayoutEntry(transaction);
        const entries = (isNotEmptyArray(siblings) ? siblings : [transaction]).map(getYieldPayoutEntry).filter(isDefined);
        const baseAmounts = entries.map(item => item.baseAmount);
        const baseAmount =
            baseAmounts.every(isDefined) && isNotEmptyArray(baseAmounts) ? baseAmounts.reduce((sum, amount) => sum + amount, 0) : null;
        const formatBase =
            resolveSmallAmountDecimalPlaces(Math.abs(convertFromMicroUnits(baseAmount ?? 0))) > 0 ? formatSmallAmount : formatAmount;
        const nativeAmount = entries.reduce((sum, item) => sum + item.amount, 0);
        const nativeLabel = isDefined(entry)
            ? formatInstrumentAmount(
                  Math.abs(convertFromMicroUnits(nativeAmount)),
                  entry.account.instrument.symbol,
                  entry.account.instrument.type
              )
            : '';
        const amountLabel =
            isDefined(baseAmount) && !isNative ? formatBase(Math.abs(convertFromMicroUnits(baseAmount)), symbol) : nativeLabel;

        return isTax ? `${MINUS}${amountLabel}` : amountLabel;
    };
};
