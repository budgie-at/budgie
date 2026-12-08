import { Trans } from '@lingui/react/macro';
import { Text, View } from 'react-native';

import { isPositiveNumber } from '@rnw-community/shared';

import { FOOTNOTE_MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/footnote-max-font-size-multiplier.constant';
import { TITLE_MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/title-max-font-size-multiplier.constant';
import { MARKET_CHART_HEIGHTS } from '../../../market-data/constant/market-chart-heights.constant';
import { MarketChartValueKindEnum } from '../../../market-data/enum/market-chart-value-kind.enum';
import { WealthSelector } from '../../selector/wealth.selector';

interface Props {
    readonly pointCount: number;
}

const STATUS_STYLE = { height: MARKET_CHART_HEIGHTS[MarketChartValueKindEnum.NET_WORTH] };

export const WealthChartStatus = ({ pointCount }: Props) => (
    <View
        className="w-full items-center justify-center gap-y-xs overflow-hidden px-7xl"
        style={STATUS_STYLE}
        testID={WealthSelector.ChartEmpty}
    >
        <Text
            className="text-secondary-foreground text-center text-[15px] font-semibold"
            numberOfLines={2}
            maxFontSizeMultiplier={TITLE_MAX_FONT_SIZE_MULTIPLIER}
        >
            {isPositiveNumber(pointCount) ? <Trans>Net worth tracked from today</Trans> : <Trans>No net worth history yet</Trans>}
        </Text>
        <Text
            className="text-secondary-foreground text-center text-[13px]"
            numberOfLines={2}
            maxFontSizeMultiplier={FOOTNOTE_MAX_FONT_SIZE_MULTIPLIER}
        >
            {isPositiveNumber(pointCount) ? (
                <Trans>The chart line starts tomorrow</Trans>
            ) : (
                <Trans>The chart fills in as you add transactions</Trans>
            )}
        </Text>
    </View>
);
