import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';

import { isPositiveNumber } from '@rnw-community/shared';

import { PROTECTED_HERO_PLACEHOLDER } from '../../@generic/constant/protected-hero-placeholder.constant';
import { useIsAmountProtected } from '../../@generic/hook/use-is-amount-protected.hook';
import { useDisplayFormatDigits } from '../../i18n/hook/use-display-format-digits.hook';
import { useMarketPriceHeroSuffix } from '../../market-data/hook/use-market-price-hero-suffix.hook';
import { getMarketChangeSign } from '../../market-data/utils/get-market-change-sign.util';
import { getMarketMoveClassName } from '../../market-data/utils/get-market-move-class-name.util';
import { defaultInstrumentAtom } from '../../settings/constants/settings-atoms.constant';

import type { NetWorthPointInterface } from '@budgie/market';

export const useNetWorthHeroChange = (
    latestPoint: Pick<NetWorthPointInterface, 'day' | 'value' | 'isEstimated'>,
    scrubbedPoint: Pick<NetWorthPointInterface, 'day' | 'value' | 'isEstimated'> | null,
    basePoint: Pick<NetWorthPointInterface, 'day' | 'value'> | null,
    periodLabel: string
) => {
    const { t } = useLingui();
    const { symbol } = useAtomValue(defaultInstrumentAtom);
    const formatAmount = useDisplayFormatDigits();
    const isAmountProtected = useIsAmountProtected();

    const point = scrubbedPoint ?? latestPoint;
    const { suffixLabel } = useMarketPriceHeroSuffix(latestPoint.day, scrubbedPoint?.day, periodLabel, basePoint?.day ?? null);
    const changeSuffix = point.isEstimated ? `${t`Estimated`} · ${suffixLabel}` : suffixLabel;
    const baseValue = basePoint?.value ?? point.value;
    const change = point.value - baseValue;

    return isAmountProtected
        ? { changeLabel: `${PROTECTED_HERO_PLACEHOLDER} `, changeClassName: getMarketMoveClassName(0), changeSuffix }
        : {
              changeLabel: `${getMarketChangeSign(change)}${formatAmount(Math.abs(change), symbol)} `,
              changeClassName: getMarketMoveClassName(isPositiveNumber(baseValue) ? change / baseValue : Math.sign(change)),
              changeSuffix
          };
};
