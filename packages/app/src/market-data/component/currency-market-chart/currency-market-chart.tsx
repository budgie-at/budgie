import { useState } from 'react';
import { View, useWindowDimensions } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import Svg, { Defs, LinearGradient, Stop } from 'react-native-svg';
import { useCSSVariable } from 'uniwind';

import { isNumber, isString } from '@rnw-community/shared';

import { StyledLine } from '../../../@generic/component/styled-line/styled-line';
import { useIsAmountProtected } from '../../../@generic/hook/use-is-amount-protected.hook';
import { MARKET_CHART_HEIGHTS } from '../../constant/market-chart-heights.constant';
import { MarketChartToneEnum } from '../../enum/market-chart-tone.enum';
import { MarketChartValueKindEnum } from '../../enum/market-chart-value-kind.enum';
import { useMarketChartAccessibility } from '../../hook/use-market-chart-accessibility.hook';
import { useMarketChartScrub } from '../../hook/use-market-chart-scrub.hook';
import { buildMarketChartGeometry } from '../../utils/build-market-chart-geometry.util';
import { getMarketChartTone } from '../../utils/get-market-chart-tone.util';
import { CurrencyMarketChartCursor } from '../currency-market-chart-cursor/currency-market-chart-cursor';
import { CurrencyMarketChartDateChip } from '../currency-market-chart-date-chip/currency-market-chart-date-chip';
import { CurrencyMarketChartScrubClip } from '../currency-market-chart-scrub-clip/currency-market-chart-scrub-clip';
import { CurrencyMarketChartSeries } from '../currency-market-chart-series/currency-market-chart-series';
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
const FILL_ID = 'currency-market-chart-fill';
const PAST_CLIP_ID = 'currency-market-chart-past';
const FUTURE_CLIP_ID = 'currency-market-chart-future';
const FILL_URL = `url(#${FILL_ID})`;
const PAST_CLIP_URL = `url(#${PAST_CLIP_ID})`;
const FUTURE_CLIP_URL = `url(#${FUTURE_CLIP_ID})`;
const FILL_TOP_OPACITY = 0.1;
const FUTURE_OPACITY = 0.35;
const BASELINE_DASH = '2 4';
const TIMELINE_HEIGHT = 20;
const PRICE_HEIGHT = MARKET_CHART_HEIGHTS[MarketChartValueKindEnum.PRICE];
const NET_WORTH_HEIGHT = MARKET_CHART_HEIGHTS[MarketChartValueKindEnum.NET_WORTH];
const CHART_LAYOUTS = {
    [MarketChartValueKindEnum.PRICE]: { chart: { height: PRICE_HEIGHT }, plot: { height: PRICE_HEIGHT - TIMELINE_HEIGHT } },
    [MarketChartValueKindEnum.NET_WORTH]: { chart: { height: NET_WORTH_HEIGHT }, plot: { height: NET_WORTH_HEIGHT - TIMELINE_HEIGHT } }
} as const;
const LINE_WIDTH = 2;
const FLAT_LINE_WIDTH = 1.5;
const TONE_STYLES = {
    [MarketChartToneEnum.POSITIVE]: {
        colorVariable: '--color-positive-strong',
        strokeClassName: 'accent-positive-strong',
        dotClassName: 'bg-positive-strong'
    },
    [MarketChartToneEnum.NEGATIVE]: {
        colorVariable: '--color-destructive-strong',
        strokeClassName: 'accent-destructive-strong',
        dotClassName: 'bg-destructive-strong'
    },
    [MarketChartToneEnum.NEUTRAL]: {
        colorVariable: '--color-secondary-foreground',
        strokeClassName: 'accent-secondary-foreground',
        dotClassName: 'bg-primary'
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
    const values = prices.map(price => price.price);
    const [width, setWidth] = useState(windowWidth - SCREEN_PADDING_X);
    const { activeIndex, panGesture, handleSelect } = useMarketChartScrub(width, values.length, onScrub);
    const accessibilityProps = useMarketChartAccessibility(prices, rangeLabel, selectedIndex, handleSelect, valueKind);
    const layout = CHART_LAYOUTS[valueKind];
    const geometry = buildMarketChartGeometry(
        values,
        width,
        layout.plot.height,
        prices.map(price => price.isEstimated === true)
    );
    const isNeutral = geometry.isFlat || (valueKind === MarketChartValueKindEnum.NET_WORTH && isAmountProtected);
    const tone = TONE_STYLES[isNeutral ? MarketChartToneEnum.NEUTRAL : getMarketChartTone(values)];
    const lineColor = useCSSVariable(tone.colorVariable);
    const scrubDate = isNumber(selectedIndex) ? (prices.at(selectedIndex)?.priceDate ?? null) : null;

    const series = {
        linePath: geometry.linePath,
        estimatedLinePath: geometry.estimatedLinePath,
        areaPath: geometry.areaPath,
        fill: isString(lineColor) && !geometry.isFlat ? FILL_URL : null,
        strokeClassName: tone.strokeClassName,
        strokeWidth: geometry.isFlat ? FLAT_LINE_WIDTH : LINE_WIDTH
    };

    const handleLayout = (event: LayoutChangeEvent) => void setWidth(event.nativeEvent.layout.width);

    return (
        <View {...accessibilityProps} className="w-full" style={layout.chart} testID={testID}>
            <GestureDetector gesture={panGesture}>
                <View className="w-full" style={layout.plot} onLayout={handleLayout}>
                    <Svg width={width} height={layout.plot.height}>
                        <Defs>
                            {isString(lineColor) ? (
                                <LinearGradient id={FILL_ID} x1="0" y1="0" x2="0" y2="1">
                                    <Stop offset="0" stopColor={lineColor} stopOpacity={FILL_TOP_OPACITY} />
                                    <Stop offset="1" stopColor={lineColor} stopOpacity={0} />
                                </LinearGradient>
                            ) : null}
                            <CurrencyMarketChartScrubClip
                                pastClipID={PAST_CLIP_ID}
                                futureClipID={FUTURE_CLIP_ID}
                                activeIndex={activeIndex}
                                xs={geometry.xs}
                                width={width}
                                height={layout.plot.height}
                            />
                        </Defs>
                        {valueKind === MarketChartValueKindEnum.NET_WORTH ? null : (
                            <StyledLine
                                x1={geometry.firstX}
                                y1={geometry.baselineY}
                                x2={geometry.lastX}
                                y2={geometry.baselineY}
                                strokeClassName="accent-secondary-foreground"
                                strokeWidth={1}
                                strokeDasharray={BASELINE_DASH}
                            />
                        )}
                        <CurrencyMarketChartSeries {...series} clipPath={PAST_CLIP_URL} opacity={1} />
                        <CurrencyMarketChartSeries {...series} clipPath={FUTURE_CLIP_URL} opacity={FUTURE_OPACITY} />
                    </Svg>

                    <CurrencyMarketChartDateChip activeIndex={activeIndex} xs={geometry.xs} chartWidth={width} priceDate={scrubDate} />

                    <CurrencyMarketChartCursor
                        activeIndex={activeIndex}
                        xs={geometry.xs}
                        ys={geometry.ys}
                        dotClassName={tone.dotClassName}
                    />
                </View>
            </GestureDetector>

            <CurrencyMarketChartTimeline startLabel={startLabel} endLabel={endLabel} />
        </View>
    );
};
