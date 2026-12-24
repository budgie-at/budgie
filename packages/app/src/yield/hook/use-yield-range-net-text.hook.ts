import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';

import { isDefined, isNotEmptyString, isPositiveNumber } from '@rnw-community/shared';

import { defaultInstrumentAtom } from '../../settings/constants/settings-atoms.constant';

import { useFormatYieldRate } from './use-format-yield-rate.hook';
import { useYieldAmountLabel } from './use-yield-amount-label.hook';
import { useYieldFormatNet } from './use-yield-format-net.hook';

import type { YieldSummaryInterface } from '@budgie/market';

export const useYieldRangeNetText = ({
    earned,
    tax,
    annualYield,
    displayInstrument,
    baseEarned
}: Pick<YieldSummaryInterface, 'earned' | 'tax' | 'annualYield' | 'displayInstrument' | 'baseEarned'>): string => {
    const { t } = useLingui();
    const formatRate = useFormatYieldRate();
    const formatNet = useYieldFormatNet();
    const formatAmount = useYieldAmountLabel();
    const { symbol: baseSymbol } = useAtomValue(defaultInstrumentAtom);

    const { net: rangeNet } = formatNet(earned.value, tax);
    const netText = isPositiveNumber(tax) ? t`${rangeNet} after tax` : t`No tax withheld`;
    const formattedRate = isDefined(annualYield.rate) ? formatRate(annualYield.rate) : '';

    const rateText = isDefined(annualYield.rate) ? t`${netText} · ${formattedRate} annual yield` : netText;
    const amount = formatAmount(baseEarned, baseSymbol);
    const baseText = isDefined(displayInstrument) && isPositiveNumber(baseEarned) ? t`≈ ${amount}` : '';

    return [baseText, rateText].filter(isNotEmptyString).join(' · ');
};
