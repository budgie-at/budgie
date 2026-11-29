import { InstrumentTypeEnum } from '@budgie/contracts';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';

import { isDefined, isNotEmptyString, isPositiveNumber } from '@rnw-community/shared';

import { useProtectedAmountLabel } from '../../@generic/hook/use-protected-amount-label.hook';
import { resolveSmallAmountDecimalPlaces } from '../../i18n/utils/resolve-small-amount-decimal-places.util';
import { defaultInstrumentAtom } from '../../settings/constants/settings-atoms.constant';

import { useYieldPositionRateText } from './use-yield-position-rate-text.hook';

import type { YieldPositionSummaryInterface } from '@budgie/market';

export const useYieldPositionRowText = (
    position: Pick<YieldPositionSummaryInterface, 'title' | 'instrumentType' | 'earned' | 'annualYield' | 'accruing'>,
    rangeCaption: string
) => {
    const { t } = useLingui();
    const isAccruingOnly = isDefined(position.accruing) && !isPositiveNumber(position.earned);
    const formatAmount = useProtectedAmountLabel(resolveSmallAmountDecimalPlaces(isAccruingOnly ? position.accruing : position.earned));
    const { symbol } = useAtomValue(defaultInstrumentAtom);
    const rateText = useYieldPositionRateText(position.annualYield);

    const { title } = position;
    const earned = formatAmount(position.earned, symbol);
    const accruingAmount = formatAmount(position.accruing ?? 0, symbol);
    const [trailing, trailingSecondary, secondary] = isAccruingOnly
        ? ['', t`${accruingAmount} accruing`, t`${accruingAmount} accruing`]
        : [earned, rateText, rateText];
    const wholeBalance =
        position.instrumentType === InstrumentTypeEnum.CRYPTO && isDefined(position.annualYield.rate) ? t` on whole balance` : '';
    const accessibilityLabel = isNotEmptyString(secondary)
        ? t`${title}, earned ${earned} ${rangeCaption}, ${secondary}${wholeBalance}`
        : t`${title}, earned ${earned} ${rangeCaption}`;

    return { trailing, trailingSecondary, accessibilityLabel };
};
