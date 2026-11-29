import { use } from 'react';
import { Text } from 'react-native';

import { isPositiveNumber } from '@rnw-community/shared';

import { FOOTNOTE_MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/footnote-max-font-size-multiplier.constant';
import { PROTECTED_AMOUNT_PLACEHOLDER } from '../../../@generic/constant/protected-amount-placeholder.constant';
import { useIsAmountProtected } from '../../../@generic/hook/use-is-amount-protected.hook';
import { THOUSAND } from '../../../i18n/constant/compact-thresholds.constant';
import { useFormatCompactDigits } from '../../../i18n/hook/use-format-compact-digits.hook';
import { YieldScreenContext } from '../../context/yield-screen.context';
import { useYieldAmountLabel } from '../../hook/use-yield-amount-label.hook';
import { resolveYieldChartLabelTop } from '../../utils/resolve-yield-chart-label-top.util';

import type { YieldAxisInterface } from '../../interface/yield-axis.interface';
import type { YieldBarLayoutInterface } from '../../interface/yield-bar-layout.interface';

interface Props {
    readonly totals: readonly number[];
    readonly layout: YieldBarLayoutInterface;
    readonly axis: YieldAxisInterface;
}

export const YieldChartPeakLabel = ({ totals, layout, axis }: Props) => {
    const isAmountProtected = useIsAmountProtected();
    const formatCompact = useFormatCompactDigits(THOUSAND);
    const { symbol, decimalPlaces } = use(YieldScreenContext);
    const formatAmount = useYieldAmountLabel();

    const peakTotal = Math.max(0, ...totals);

    if (peakTotal <= 0) {
        return null;
    }

    const peakIndex = totals.indexOf(peakTotal);
    const visibleLabel = isPositiveNumber(decimalPlaces) ? formatAmount(peakTotal, symbol) : formatCompact(peakTotal, symbol);
    const peakLabel = isAmountProtected ? PROTECTED_AMOUNT_PLACEHOLDER : visibleLabel;
    const peakStyle = {
        left: (layout.xs.at(peakIndex) ?? 0) - layout.barWidth,
        top: resolveYieldChartLabelTop(layout.zeroY - (peakTotal / axis.top) * layout.zeroY)
    };

    return (
        <Text
            pointerEvents="none"
            maxFontSizeMultiplier={FOOTNOTE_MAX_FONT_SIZE_MULTIPLIER}
            className="absolute text-[11px] font-medium tabular-nums text-secondary-foreground"
            style={peakStyle}
        >
            {peakLabel}
        </Text>
    );
};
