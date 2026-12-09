import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';

import { isNotEmptyString } from '@rnw-community/shared';

import { PROTECTED_AMOUNT_CLASSNAME } from '../../@generic/constant/protected-amount-class-name.constant';
import { PROTECTED_HERO_PLACEHOLDER } from '../../@generic/constant/protected-hero-placeholder.constant';
import { useIsAmountProtected } from '../../@generic/hook/use-is-amount-protected.hook';
import { DEFAULT_DECIMAL_PLACES } from '../../i18n/constant/default-decimal-places.constant';
import { useDisplayFormatDigits } from '../../i18n/hook/use-display-format-digits.hook';
import { getMarketChangeSign } from '../../market-data/utils/get-market-change-sign.util';
import { getMarketMoveClassName } from '../../market-data/utils/get-market-move-class-name.util';
import { roundHalfExpand } from '../../market-data/utils/round-half-expand.util';
import { defaultInstrumentAtom } from '../../settings/constants/settings-atoms.constant';

import type { NetWorthPointInterface } from '@budgie/market';

export const useNetWorthHeroChange = (
    latestPoint: Pick<NetWorthPointInterface, 'day' | 'value' | 'isEstimated'>,
    scrubbedPoint: Pick<NetWorthPointInterface, 'day' | 'value' | 'isEstimated'> | null,
    basePoint: Pick<NetWorthPointInterface, 'day' | 'value' | 'isEstimated'> | null,
    periodLabel: string
) => {
    const { t } = useLingui();
    const { symbol } = useAtomValue(defaultInstrumentAtom);
    const formatAmount = useDisplayFormatDigits();
    const isAmountProtected = useIsAmountProtected();

    const point = scrubbedPoint ?? latestPoint;
    const pointValue = roundHalfExpand(point.value, DEFAULT_DECIMAL_PLACES);
    const baseValue = roundHalfExpand(basePoint?.value ?? point.value, DEFAULT_DECIMAL_PLACES);
    const change = pointValue - baseValue;
    const share = baseValue === 0 ? Math.sign(change) : change / Math.abs(baseValue);
    const amountLabel = isAmountProtected
        ? PROTECTED_HERO_PLACEHOLDER
        : `${getMarketChangeSign(change)}${formatAmount(Math.abs(change), symbol)}`;
    const isBaseEstimated = basePoint?.isEstimated === true && !point.isEstimated;
    const estimatedSuffix = isBaseEstimated ? ` ·\u00A0${t`Estimated`}` : '';
    const isBaseDay = point.day === basePoint?.day;
    const accessibilityLabel = [isAmountProtected ? '' : amountLabel, periodLabel, isBaseEstimated ? t`estimated` : '']
        .filter(isNotEmptyString)
        .join(', ');

    return {
        changeLabel: isBaseDay ? '' : amountLabel,
        changeClassName: isAmountProtected ? PROTECTED_AMOUNT_CLASSNAME : getMarketMoveClassName(share),
        changeSuffix: isBaseDay ? '' : `${periodLabel}${estimatedSuffix}`,
        accessibilityLabel
    };
};
