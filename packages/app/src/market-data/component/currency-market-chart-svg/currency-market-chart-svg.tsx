import Svg, { Defs } from 'react-native-svg';
import { useCSSVariable } from 'uniwind';

import { isString } from '@rnw-community/shared';

import { MarketChartValueKindEnum } from '../../enum/market-chart-value-kind.enum';
import { CurrencyMarketChartFill } from '../currency-market-chart-fill/currency-market-chart-fill';
import { CurrencyMarketChartGuide } from '../currency-market-chart-guide/currency-market-chart-guide';
import { CurrencyMarketChartScrubClip } from '../currency-market-chart-scrub-clip/currency-market-chart-scrub-clip';
import { CurrencyMarketChartSeries } from '../currency-market-chart-series/currency-market-chart-series';

import type { MarketChartGeometryInterface } from '../../interface/market-chart-geometry.interface';
import type { MarketChartSvgThemeInterface } from '../../interface/market-chart-svg-theme.interface';
import type { SharedValue } from 'react-native-reanimated';

interface Props {
    readonly width: number;
    readonly height: number;
    readonly geometry: MarketChartGeometryInterface;
    readonly valueKind: MarketChartValueKindEnum;
    readonly activeIndex: SharedValue<number>;
    readonly committedIndex: number | null;
    readonly svgTheme: MarketChartSvgThemeInterface;
}

const FILL_ID = 'currency-market-chart-fill';
const FUTURE_FILL_ID = 'currency-market-chart-future-fill';
const PAST_CLIP_ID = 'currency-market-chart-past';
const FUTURE_CLIP_ID = 'currency-market-chart-future';
const FILL_URL = `url(#${FILL_ID})`;
const FUTURE_FILL_URL = `url(#${FUTURE_FILL_ID})`;
const PAST_CLIP_URL = `url(#${PAST_CLIP_ID})`;
const FUTURE_CLIP_URL = `url(#${FUTURE_CLIP_ID})`;
const LINE_WIDTH = 2;
const FLAT_LINE_WIDTH = 1.5;

export const CurrencyMarketChartSvg = ({ width, height, geometry, valueKind, activeIndex, committedIndex, svgTheme }: Props) => {
    const { isFlat, showFutureFill, activeTone, futureTone, futureOpacity } = svgTheme;
    const activeColor = useCSSVariable(activeTone.colorVariable);
    const futureColor = useCSSVariable(futureTone.colorVariable);

    const series = {
        linePath: geometry.linePath,
        estimatedLinePath: geometry.estimatedLinePath,
        areaPath: geometry.areaPath,
        fill: isString(activeColor) && !isFlat ? FILL_URL : null,
        strokeClassName: activeTone.strokeClassName,
        strokeWidth: isFlat ? FLAT_LINE_WIDTH : LINE_WIDTH
    };
    const futureSeries = {
        ...series,
        fill: isString(futureColor) && !isFlat && showFutureFill ? FUTURE_FILL_URL : null,
        strokeClassName: futureTone.strokeClassName,
        opacity: futureOpacity
    };

    return (
        <Svg width={width} height={height}>
            <Defs>
                <CurrencyMarketChartFill id={FILL_ID} color={activeColor} zeroStop={geometry.zeroStop} />
                <CurrencyMarketChartFill id={FUTURE_FILL_ID} color={futureColor} zeroStop={geometry.zeroStop} />
                <CurrencyMarketChartScrubClip
                    pastClipID={PAST_CLIP_ID}
                    futureClipID={FUTURE_CLIP_ID}
                    activeIndex={activeIndex}
                    committedIndex={committedIndex}
                    xs={geometry.xs}
                    width={width}
                    height={height}
                />
            </Defs>
            <CurrencyMarketChartGuide geometry={geometry} valueKind={valueKind} />
            <CurrencyMarketChartSeries {...series} clipPath={PAST_CLIP_URL} opacity={1} />
            <CurrencyMarketChartSeries {...futureSeries} clipPath={FUTURE_CLIP_URL} />
        </Svg>
    );
};
