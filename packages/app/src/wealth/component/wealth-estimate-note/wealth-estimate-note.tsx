import { Trans } from '@lingui/react/macro';
import { Text } from 'react-native';

import { ROW_MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/row-max-font-size-multiplier.constant';
import { cn } from '../../../@generic/utils/cn.util';
import { MARKET_CHART_PADDING_X } from '../../../market-data/constant/market-chart-padding-x.constant';
import { MIN_CHART_POINTS } from '../../../market-data/constant/min-chart-points.constant';

import type { MarketChartPointInterface } from '../../../market-data/interface/market-chart-point.interface';

interface Props {
    readonly points: readonly Pick<MarketChartPointInterface, 'isEstimated'>[];
}

const NOTE_STYLE = { paddingHorizontal: MARKET_CHART_PADDING_X };

export const WealthEstimateNote = ({ points }: Props) => {
    const isShown = points.length >= MIN_CHART_POINTS && points.some(point => point.isEstimated === true);
    const visibilityClassName = isShown ? '' : 'opacity-0';
    const importantForAccessibility = isShown ? 'auto' : 'no-hide-descendants';

    return (
        <Text
            className={cn('text-secondary-foreground pt-xs text-[12px] leading-[16px]', visibilityClassName)}
            style={NOTE_STYLE}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.5}
            maxFontSizeMultiplier={ROW_MAX_FONT_SIZE_MULTIPLIER}
            accessibilityElementsHidden={!isShown}
            importantForAccessibility={importantForAccessibility}
        >
            <Trans>Dashed line: estimated values</Trans>
        </Text>
    );
};
