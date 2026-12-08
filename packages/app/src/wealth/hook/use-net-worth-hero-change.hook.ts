import { useAtomValue } from '@effect/atom-react/Hooks';

import { isDefined, isPositiveNumber } from '@rnw-community/shared';

import { PROTECTED_HERO_PLACEHOLDER } from '../../@generic/constant/protected-hero-placeholder.constant';
import { useIsAmountProtected } from '../../@generic/hook/use-is-amount-protected.hook';
import { useDisplayFormatDigits } from '../../i18n/hook/use-display-format-digits.hook';
import { useFormatGainPercent } from '../../i18n/hook/use-format-gain-percent.hook';
import { getMarketChangeSign } from '../../market-data/utils/get-market-change-sign.util';
import { getMarketMoveClassName } from '../../market-data/utils/get-market-move-class-name.util';
import { defaultInstrumentAtom } from '../../settings/constants/settings-atoms.constant';

export const useNetWorthHeroChange = (value: number, baseValue: number) => {
    const { symbol } = useAtomValue(defaultInstrumentAtom);
    const formatAmount = useDisplayFormatDigits();
    const formatPercent = useFormatGainPercent();
    const isAmountProtected = useIsAmountProtected();

    if (isAmountProtected) {
        return { changeLabel: `${PROTECTED_HERO_PLACEHOLDER} `, changeClassName: getMarketMoveClassName(0) };
    }

    const change = value - baseValue;
    const share = isPositiveNumber(baseValue) ? change / baseValue : null;
    const percentLabel = isDefined(share) ? ` (${getMarketChangeSign(share)}${formatPercent(share)})` : '';

    return {
        changeLabel: `${getMarketChangeSign(change)}${formatAmount(Math.abs(change), symbol)}${percentLabel} `,
        changeClassName: getMarketMoveClassName(share ?? Math.sign(change))
    };
};
