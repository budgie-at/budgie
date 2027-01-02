import { useState } from 'react';
import { View, useWindowDimensions } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';

import { isNumber } from '@rnw-community/shared';

import { FOOTNOTE_MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/footnote-max-font-size-multiplier.constant';
import { ROW_MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/row-max-font-size-multiplier.constant';
import { useIsAmountProtected } from '../../../@generic/hook/use-is-amount-protected.hook';
import { MARKET_CHART_HEIGHTS } from '../../constant/market-chart-heights.constant';
import { MARKET_CHART_NO_INDEX } from '../../constant/market-chart-no-index.constant';
import { MARKET_CHART_TIMELINE_HEIGHT } from '../../constant/market-chart-timeline-height.constant';
import { MarketChartValueKindEnum } from '../../enum/market-chart-value-kind.enum';
import { useMarketChartAccessibility } from '../../hook/use-market-chart-accessibility.hook';
import { useMarketChartScrub } from '../../hook/use-market-chart-scrub.hook';
import { useMarketChartTone } from '../../hook/use-market-chart-tone.hook';
import { buildMarketChartGeometry } from '../../utils/build-market-chart-geometry.util';
import { CurrencyMarketChartCursor } from '../currency-market-chart-cursor/currency-market-chart-cursor';
import { CurrencyMarketChartDateChip } from '../currency-market-chart-date-chip/currency-market-chart-date-chip';
import { CurrencyMarketChartSvg } from '../currency-market-chart-svg/currency-market-chart-svg';
import { CurrencyMarketChartTimeline } from '../currency-market-chart-timeline/currency-market-chart-timeline';

import type { MarketChartPointInterface } from '../../interface/market-chart-point.interface';
import type { LayoutChangeEvent } from 'react-native';

interface Props {
    readonly prices: readonly MarketChartPointInterface[];
    readonly selectedIndex: number | null;
    readonly rangeLabel: string;
    readonly startLabel: string;
    readonly endLabel: string;
    readonly testID: string;
    readonly valueKind?: MarketChartValueKindEnum;
    readonly onScrub: (index: number | null) => void;
}

const SCREEN_PADDING_X = 32;
const PRICE_HEIGHT = MARKET_CHART_HEIGHTS[MarketChartValueKindEnum.PRICE];
const NET_WORTH_HEIGHT = MARKET_CHART_HEIGHTS[MarketChartValueKindEnum.NET_WORTH];
const SAVINGS_HEIGHT = MARKET_CHART_HEIGHTS[MarketChartValueKindEnum.SAVINGS];
const CHART_LAYOUTS = {
    [MarketChartValueKindEnum.PRICE]: {
        chart: { minHeight: PRICE_HEIGHT },
        plot: { height: PRICE_HEIGHT - MARKET_CHART_TIMELINE_HEIGHT },
        minHalfSpanShare: 0,
        timelineMaxFontSizeMultiplier: FOOTNOTE_MAX_FONT_SIZE_MULTIPLIER,
        timelineLines: 1,
        isNetWorth: false,
        isSavings: false
    },
    [MarketChartValueKindEnum.NET_WORTH]: {
        chart: { minHeight: NET_WORTH_HEIGHT },
        plot: { height: NET_WORTH_HEIGHT - MARKET_CHART_TIMELINE_HEIGHT },
        minHalfSpanShare: 0.01,
        timelineMaxFontSizeMultiplier: ROW_MAX_FONT_SIZE_MULTIPLIER,
        timelineLines: 1,
        isNetWorth: true,
        isSavings: false
    },
    [MarketChartValueKindEnum.SAVINGS]: {
        chart: { minHeight: SAVINGS_HEIGHT },
        plot: { height: SAVINGS_HEIGHT - MARKET_CHART_TIMELINE_HEIGHT },
        minHalfSpanShare: 0.5,
        timelineMaxFontSizeMultiplier: FOOTNOTE_MAX_FONT_SIZE_MULTIPLIER,
        timelineLines: 2,
        isNetWorth: false,
        isSavings: true
    }
} as const;

export const CurrencyMarketChart = ({
    prices,
    selectedIndex,
    rangeLabel,
    startLabel,
    endLabel,
    testID,
    valueKind = MarketChartValueKindEnum.PRICE,
    onScrub
}: Props) => {
    const { width: windowWidth } = useWindowDimensions();
    const isAmountProtected = useIsAmountProtected();
    const [width, setWidth] = useState(windowWidth - SCREEN_PADDING_X);
    const [lastScrubPoint, setLastScrubPoint] = useState<MarketChartPointInterface | null>(null);
    const layout = CHART_LAYOUTS[valueKind];
    const handleScrub = (index: number | null) => {
        if (!layout.isNetWorth && isNumber(index)) {
            setLastScrubPoint(current => prices.at(index) ?? current);
        }

        onScrub(index);
    };
    const { activeIndex, panGesture, handleSelect } = useMarketChartScrub(width, prices.length, handleScrub);
    const accessibilityProps = useMarketChartAccessibility(prices, rangeLabel, selectedIndex, handleSelect, valueKind);
    const geometry = buildMarketChartGeometry(prices, width, layout.plot.height, layout.minHalfSpanShare);
    const committedIndex = layout.isSavings ? (selectedIndex ?? MARKET_CHART_NO_INDEX) : null;
    const { activeTone, futureTone, isRangeNeutral, futureOpacity } = useMarketChartTone(
        prices,
        selectedIndex,
        layout.isSavings || (layout.isNetWorth ? isAmountProtected : geometry.isFlat)
    );
    const chipPoint = (isNumber(selectedIndex) ? prices.at(selectedIndex) : null) ?? lastScrubPoint;
    const svgTheme = {
        isFlat: layout.isNetWorth ? isRangeNeutral : geometry.isFlat,
        showFutureFill: selectedIndex === 0,
        activeTone,
        futureTone,
        futureOpacity
    };

    const handleLayout = (event: LayoutChangeEvent) => void setWidth(event.nativeEvent.layout.width);

    return (
        <View {...accessibilityProps} className="w-full" style={layout.chart} testID={testID}>
            <GestureDetector gesture={panGesture}>
                <View className="w-full" style={layout.plot} onLayout={handleLayout}>
                    <CurrencyMarketChartSvg
                        width={width}
                        height={layout.plot.height}
                        geometry={geometry}
                        valueKind={valueKind}
                        activeIndex={activeIndex}
                        committedIndex={committedIndex}
                        svgTheme={svgTheme}
                    />

                    {layout.isNetWorth ? null : (
                        <CurrencyMarketChartDateChip
                            activeIndex={activeIndex}
                            committedIndex={committedIndex}
                            xs={geometry.xs}
                            chartWidth={width}
                            point={chipPoint}
                        />
                    )}

                    <CurrencyMarketChartCursor
                        activeIndex={activeIndex}
                        committedIndex={committedIndex}
                        xs={geometry.xs}
                        ys={geometry.ys}
                        dotClassName={activeTone.dotClassName}
                    />
                </View>
            </GestureDetector>

            <CurrencyMarketChartTimeline
                startLabel={startLabel}
                endLabel={endLabel}
                maxFontSizeMultiplier={layout.timelineMaxFontSizeMultiplier}
                numberOfLines={layout.timelineLines}
            />
        </View>
    );
};
