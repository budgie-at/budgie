import { useAtomValue } from '@effect/atom-react/Hooks';
import { Trans, useLingui } from '@lingui/react/macro';
import { Text, View } from 'react-native';

import { HeroFigure } from '../../../@generic/component/hero-figure/hero-figure';
import { MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/max-font-size-multiplier.constant';
import { useIsAmountProtected } from '../../../@generic/hook/use-is-amount-protected.hook';
import { toTrueMinus } from '../../../@generic/utils/to-true-minus.util';
import { useDisplayFormatDigits } from '../../../i18n/hook/use-display-format-digits.hook';
import { defaultInstrumentAtom } from '../../../settings/constants/settings-atoms.constant';
import { WealthSelector } from '../../selector/wealth.selector';

import type { NetWorthPointInterface } from '@budgie/market';

interface Props {
    readonly point: Pick<NetWorthPointInterface, 'value' | 'isEstimated'>;
}

export const WealthHeroFigure = ({ point }: Props) => {
    const { t } = useLingui();
    const { symbol } = useAtomValue(defaultInstrumentAtom);
    const formatAmount = useDisplayFormatDigits();
    const isAmountProtected = useIsAmountProtected();

    const valueLabel = toTrueMinus(formatAmount(point.value, symbol));
    const valueAccessibilityLabel = point.isEstimated ? t`Net worth, ${valueLabel}, estimated` : t`Net worth, ${valueLabel}`;
    const accessibilityLabel = isAmountProtected ? t`Net worth` : valueAccessibilityLabel;

    return (
        <View accessible accessibilityLabel={accessibilityLabel} testID={WealthSelector.Value} className="gap-y-xxs">
            <Text maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER} className="text-[15px] font-medium text-secondary-foreground">
                <Trans>Net worth</Trans>
            </Text>
            <HeroFigure amount={point.value} currencySymbol={symbol} variant="primary" />
        </View>
    );
};
