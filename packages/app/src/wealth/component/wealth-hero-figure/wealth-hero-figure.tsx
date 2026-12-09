import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';
import { parseISO } from 'date-fns/parseISO';
import { Text, View } from 'react-native';

import { isDefined, isNotEmptyString } from '@rnw-community/shared';

import { HeroFigure } from '../../../@generic/component/hero-figure/hero-figure';
import { FOOTNOTE_MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/footnote-max-font-size-multiplier.constant';
import { MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/max-font-size-multiplier.constant';
import { MISSING_VALUE_LABEL } from '../../../@generic/constant/missing-value-label.constant';
import { useIsAmountProtected } from '../../../@generic/hook/use-is-amount-protected.hook';
import { toTrueMinus } from '../../../@generic/utils/to-true-minus.util';
import { useDisplayFormatDigits } from '../../../i18n/hook/use-display-format-digits.hook';
import { useFormatDate } from '../../../i18n/hook/use-format-date.hook';
import { defaultInstrumentAtom } from '../../../settings/constants/settings-atoms.constant';
import { WealthSelector } from '../../selector/wealth.selector';

import type { NetWorthPointInterface } from '@budgie/market';

interface Props {
    readonly point: Pick<NetWorthPointInterface, 'value' | 'isEstimated'> | null;
    readonly scrubbedDay: string | null;
}

export const WealthHeroFigure = ({ point, scrubbedDay }: Props) => {
    const { t } = useLingui();
    const { symbol } = useAtomValue(defaultInstrumentAtom);
    const formatAmount = useDisplayFormatDigits();
    const isAmountProtected = useIsAmountProtected();
    const { formatMonthAndDayAndOptionalYear } = useFormatDate();

    const isEstimated = point?.isEstimated ?? false;
    const valueLabel = isDefined(point) ? toTrueMinus(formatAmount(point.value, symbol)) : t`Unavailable`;
    const scrubbedDayLabel = isDefined(scrubbedDay)
        ? formatMonthAndDayAndOptionalYear(parseISO(scrubbedDay)).replaceAll(' ', '\u00A0')
        : '';
    const accessibilityLabel = [
        t`Net worth`,
        scrubbedDayLabel,
        isAmountProtected && isDefined(point) ? '' : valueLabel,
        isEstimated ? t`estimated` : ''
    ]
        .filter(isNotEmptyString)
        .join(', ');
    const caption = [t`Net worth`, scrubbedDayLabel, isEstimated ? t`Estimated` : ''].filter(isNotEmptyString).join(' · ');

    const figure = isDefined(point) ? (
        <HeroFigure amount={point.value} currencySymbol={symbol} variant="primary" />
    ) : (
        <Text
            numberOfLines={1}
            maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}
            className="text-8xl font-semibold text-secondary-foreground"
        >
            {MISSING_VALUE_LABEL}
        </Text>
    );

    return (
        <View accessible accessibilityLabel={accessibilityLabel} testID={WealthSelector.Value} className="gap-y-sm">
            <View className="min-h-[28px] justify-center">
                <Text
                    maxFontSizeMultiplier={FOOTNOTE_MAX_FONT_SIZE_MULTIPLIER}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.7}
                    className="text-[15px] font-medium text-secondary-foreground"
                >
                    {caption}
                </Text>
            </View>
            {figure}
        </View>
    );
};
