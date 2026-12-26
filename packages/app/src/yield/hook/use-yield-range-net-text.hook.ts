import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';

import { isDefined, isNotEmptyString, isPositiveNumber } from '@rnw-community/shared';

import { useProtectedAmountLabel } from '../../@generic/hook/use-protected-amount-label.hook';
import { resolveSmallAmountDecimalPlaces } from '../../i18n/utils/resolve-small-amount-decimal-places.util';
import { defaultInstrumentAtom } from '../../settings/constants/settings-atoms.constant';

import { useYieldAmountLabel } from './use-yield-amount-label.hook';
import { useYieldFormatNet } from './use-yield-format-net.hook';

import type { YieldSummaryInterface } from '@budgie/market';

export const useYieldRangeNetText = (summary: YieldSummaryInterface): string => {
    const { earned, tax, displayInstrument, baseEarned, positions } = summary;
    const { t } = useLingui();
    const formatNet = useYieldFormatNet();
    const formatAmount = useYieldAmountLabel();
    const accruing = positions.length === 1 ? (positions.at(0)?.accruing ?? 0) : 0;
    const formatAccruing = useProtectedAmountLabel(resolveSmallAmountDecimalPlaces(accruing));
    const { symbol: baseSymbol } = useAtomValue(defaultInstrumentAtom);

    const { net: rangeNet } = formatNet(earned.value, tax);
    const untaxedText = isPositiveNumber(earned.value) ? t`No tax withheld` : '';
    const netText = isPositiveNumber(tax) ? t`${rangeNet} after tax` : untaxedText;
    const accruingAmount = formatAccruing(accruing, baseSymbol);
    const accruingText = isPositiveNumber(accruing) ? t`${accruingAmount} accruing` : '';
    const amount = formatAmount(baseEarned, baseSymbol);
    const baseText = isDefined(displayInstrument) && isPositiveNumber(baseEarned) ? t`≈ ${amount}` : '';

    return [baseText, netText, accruingText].filter(isNotEmptyString).join(' · ');
};
