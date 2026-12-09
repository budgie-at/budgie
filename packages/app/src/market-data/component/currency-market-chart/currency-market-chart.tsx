import { useState } from 'react';
import { View, useWindowDimensions } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import Svg, { Defs } from 'react-native-svg';

import { isNumber, isString } from '@rnw-community/shared';

import { FOOTNOTE_MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/footnote-max-font-size-multiplier.constant';
import { ROW_MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/row-max-font-size-multiplier.constant';
import { useIsAmountProtected } from '../../../@generic/hook/use-is-amount-protected.hook';
import { MARKET_CHART_HEIGHTS } from '../../constant/market-chart-heights.constant';
import { MARKET_CHART_TIMELINE_HEIGHT } from '../../constant/market-chart-timeline-height.constant';
import { MarketChartValueKindEnum } from '../../enum/market-chart-value-kind.enum';
import { useMarketChartAccessibility } from '../../hook/use-market-chart-accessibility.hook';
import { useMarketChartScrub } from '../../hook/use-market-chart-scrub.hook';
import { useMarketChartTone } from '../../hook/use-market-chart-tone.hook';
import { buildMarketChartGeometry } from '../../utils/build-market-chart-geometry.util';
import { CurrencyMarketChartCursor } from '../currency-market-chart-cursor/currency-market-chart-cursor';
import { CurrencyMarketChartDateChip } from '../currency-market-chart-date-chip/currency-market-chart-date-chip';
import { CurrencyMarketChartFill } from '../currency-market-chart-fill/currency-market-chart-fill';
import { CurrencyMarketChartGuide } from '../currency-market-chart-guide/currency-market-chart-guide';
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
const FUTURE_FILL_ID = 'currency-market-chart-future-fill';
const PAST_CLIP_ID = 'currency-market-chart-past';
const FUTURE_CLIP_ID = 'currency-market-chart-future';
const FILL_URL = `url(#${FILL_ID})`;
const FUTURE_FILL_URL = `url(#${FUTURE_FILL_ID})`;
const PAST_CLIP_URL = `url(#${PAST_CLIP_ID})`;
const FUTURE_CLIP_URL = `url(#${FUTURE_CLIP_ID})`;
const PRICE_HEIGHT = MARKET_CHART_HEIGHTS[MarketChartValueKindEnum.PRICE];
const NET_WORTH_HEIGHT = MARKET_CHART_HEIGHTS[MarketChartValueKindEnum.NET_WORTH];
const CHART_LAYOUTS = {
    [MarketChartValueKindEnum.PRICE]: {
        chart: { minHeight: PRICE_HEIGHT },
        plot: { height: PRICE_HEIGHT - MARKET_CHART_TIMELINE_HEIGHT },
        minHalfSpanShare: 0,
        timelineMaxFontSizeMultiplier: FOOTNOTE_MAX_FONT_SIZE_MULTIPLIER
    },
    [MarketChartValueKindEnum.NET_WORTH]: {
        chart: { minHeight: NET_WORTH_HEIGHT },
        plot: { height: NET_WORTH_HEIGHT - MARKET_CHART_TIMELINE_HEIGHT },
        minHalfSpanShare: 0.01,
        timelineMaxFontSizeMultiplier: ROW_MAX_FONT_SIZE_MULTIPLIER
    }
} as const;
const LINE_WIDTH = 2;
const FLAT_LINE_WIDTH = 1.5;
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
    const { activeIndex, panGesture, handleSelect } = useMarketChartScrub(width, prices.length, onScrub);
    const accessibilityProps = useMarketChartAccessibility(prices, rangeLabel, selectedIndex, handleSelect, valueKind);
    const isNetWorth = valueKind === MarketChartValueKindEnum.NET_WORTH;
    const layout = CHART_LAYOUTS[valueKind];
    const geometry = buildMarketChartGeometry(prices, width, layout.plot.height, layout.minHalfSpanShare);
    const tone = useMarketChartTone(prices, selectedIndex, isNetWorth ? isAmountProtected : geometry.isFlat);
    const isFlat = isNetWorth ? tone.isRangeNeutral : geometry.isFlat;
    const scrubDate = isNumber(selectedIndex) ? (prices.at(selectedIndex)?.priceDate ?? null) : null;

    const series = {
        linePath: geometry.linePath,
        estimatedLinePath: geometry.estimatedLinePath,
        areaPath: geometry.areaPath,
        fill: isString(tone.activeColor) && !isFlat ? FILL_URL : null,
        strokeClassName: tone.activeTone.strokeClassName,
        strokeWidth: isFlat ? FLAT_LINE_WIDTH : LINE_WIDTH
    };
    const futureSeries = {
        ...series,
        fill: isString(tone.futureColor) && !isFlat && selectedIndex === 0 ? FUTURE_FILL_URL : null,
        strokeClassName: tone.futureTone.strokeClassName,
        opacity: tone.futureOpacity
    };

    const handleLayout = (event: LayoutChangeEvent) => void setWidth(event.nativeEvent.layout.width);

    return (
        <View {...accessibilityProps} className="w-full" style={layout.chart} testID={testID}>
            <GestureDetector gesture={panGesture}>
                <View className="w-full" style={layout.plot} onLayout={handleLayout}>
                    <Svg width={width} height={layout.plot.height}>
                        <Defs>
                            <CurrencyMarketChartFill id={FILL_ID} color={tone.activeColor} zeroStop={geometry.zeroStop} />
                            <CurrencyMarketChartFill id={FUTURE_FILL_ID} color={tone.futureColor} zeroStop={geometry.zeroStop} />
                            <CurrencyMarketChartScrubClip
                                pastClipID={PAST_CLIP_ID}
                                futureClipID={FUTURE_CLIP_ID}
                                activeIndex={activeIndex}
                                xs={geometry.xs}
                                width={width}
                                height={layout.plot.height}
                            />
                        </Defs>
                        <CurrencyMarketChartGuide geometry={geometry} valueKind={valueKind} />
                        <CurrencyMarketChartSeries {...series} clipPath={PAST_CLIP_URL} opacity={1} />
                        <CurrencyMarketChartSeries {...futureSeries} clipPath={FUTURE_CLIP_URL} />
                    </Svg>

                    {isNetWorth ? null : (
                        <CurrencyMarketChartDateChip activeIndex={activeIndex} xs={geometry.xs} chartWidth={width} priceDate={scrubDate} />
                    )}

                    <CurrencyMarketChartCursor
                        activeIndex={activeIndex}
                        xs={geometry.xs}
                        ys={geometry.ys}
                        dotClassName={tone.activeTone.dotClassName}
                    />
                </View>
            </GestureDetector>

            <CurrencyMarketChartTimeline
                startLabel={startLabel}
                endLabel={endLabel}
                maxFontSizeMultiplier={layout.timelineMaxFontSizeMultiplier}
            />
        </View>
    );
};
