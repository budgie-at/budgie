import { InstrumentTypeEnum } from '@budgie/contracts';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';

import { isDefined, isPositiveNumber } from '@rnw-community/shared';

import { resolveSmallAmountDecimalPlaces } from '../../i18n/utils/resolve-small-amount-decimal-places.util';
import { defaultInstrumentAtom } from '../../settings/constants/settings-atoms.constant';

import { useFormatYieldFigureAmount } from './use-format-yield-figure-amount.hook';

import type { YieldPositionSummaryInterface } from '@budgie/market';

export const useYieldPositionRowText = (
    position: Pick<YieldPositionSummaryInterface, 'title' | 'instrumentType' | 'earned' | 'annualYield' | 'accruing'>,
    subtitle: string,
    rangeCaption: string
) => {
    const { t } = useLingui();
    const { symbol } = useAtomValue(defaultInstrumentAtom);
    const isAccruingOnly = isPositiveNumber(position.accruing) && !isPositiveNumber(position.earned);
    const formatAmount = useFormatYieldFigureAmount(
        symbol,
        resolveSmallAmountDecimalPlaces(isAccruingOnly ? position.accruing : position.earned)
    );

    const { title } = position;
    const earned = formatAmount(position.earned);
    const accruingAmount = formatAmount(position.accruing ?? 0);
    const accruingText = t`${accruingAmount} accruing`;
    const secondary = isAccruingOnly ? `${accruingText}, ${subtitle}` : subtitle;
    const wholeBalance =
        position.instrumentType === InstrumentTypeEnum.CRYPTO && isDefined(position.annualYield.rate) ? t` on whole balance` : '';

    return {
        amount: isAccruingOnly ? accruingText : earned,
        isAccruingOnly,
        accessibilityLabel: t`${title}, earned ${earned} ${rangeCaption}, ${secondary}${wholeBalance}`
    };
};
