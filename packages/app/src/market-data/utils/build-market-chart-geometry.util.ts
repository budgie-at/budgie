import { isPositiveNumber } from '@rnw-community/shared';

import { MARKET_CHART_ESTIMATED_DASH } from '../constant/market-chart-estimated-dash.constant';
import { MARKET_CHART_PADDING_X } from '../constant/market-chart-padding-x.constant';

import type { MarketChartGeometryInterface } from '../interface/market-chart-geometry.interface';
import type { MarketChartPointInterface } from '../interface/market-chart-point.interface';

const PADDING_Y = 24;
const MIDDLE = 0.5;
const FLAT_RELATIVE_SPAN = 0.01;
const MIN_RELATIVE_HALF_SPAN = 0.005;
const FLAT_SPAN_PADDING = 1.1;
const ESTIMATED_DASH_PERIOD = MARKET_CHART_ESTIMATED_DASH.reduce((total, length) => total + length, 0);

const toCommand = (command: string, x: number, y: number): string => `${command}${x},${y}`;

export const buildMarketChartGeometry = (
    prices: readonly MarketChartPointInterface[],
    width: number,
    plotHeight: number,
    minHalfSpanShare: number
): MarketChartGeometryInterface => {
    const values = prices.map(point => point.price);
    const low = Math.min(...values);
    const high = Math.max(...values);
    const mean = values.reduce((total, value) => total + value, 0) / Math.max(values.length, 1);
    const minHalfSpan = Math.abs(mean) * MIN_RELATIVE_HALF_SPAN;
    const isFlat = high === low || high - low < Math.abs(mean) * FLAT_RELATIVE_SPAN;
    const meanMagnitude = values.reduce((total, value) => total + Math.abs(value), 0) / Math.max(values.length, 1);
    const naturalHalfSpan = isFlat ? Math.max(minHalfSpan, Math.max(high - mean, mean - low) * FLAT_SPAN_PADDING) : (high - low) * MIDDLE;
    const halfSpan = Math.max(naturalHalfSpan, meanMagnitude * minHalfSpanShare);
    const min = (isFlat ? mean : (high + low) * MIDDLE) - halfSpan;
    const range = halfSpan * 2;
    const drawableWidth = Math.max(width - MARKET_CHART_PADDING_X * 2, 0);
    const drawableHeight = plotHeight - PADDING_Y * 2;
    const lastIndex = Math.max(values.length - 1, 1);
    const toY = (value: number) => PADDING_Y + (1 - (isPositiveNumber(range) ? (value - min) / range : MIDDLE)) * drawableHeight;
    const xs = values.map((_, index) => MARKET_CHART_PADDING_X + (index / lastIndex) * drawableWidth);
    const ys = values.map(toY);
    const linePath = xs.map((x, index) => toCommand(index === 0 ? 'M' : 'L', x, ys[index] ?? 0)).join(' ');
    const isEstimatedSegment = (index: number) => prices.at(index)?.isEstimated === true || prices.at(index - 1)?.isEstimated === true;
    const isDashBreakSegment = (index: number) => {
        const width = Math.abs((xs[index] ?? 0) - (xs[index - 1] ?? 0));
        const height = Math.abs((ys[index] ?? 0) - (ys[index - 1] ?? 0));

        return index > 0 && height > width && Math.hypot(width, height) > ESTIMATED_DASH_PERIOD;
    };
    const buildSegmentsPath = (isEstimated: boolean) =>
        xs
            .flatMap((x, index) => {
                if (index === 0 || isEstimatedSegment(index) !== isEstimated) {
                    return [];
                }

                const isDashRestart = isEstimated && (isDashBreakSegment(index) || isDashBreakSegment(index - 1));
                const move =
                    index === 1 || isEstimatedSegment(index - 1) !== isEstimated || isDashRestart
                        ? [toCommand('M', xs[index - 1] ?? 0, ys[index - 1] ?? 0)]
                        : [];

                return [...move, toCommand('L', x, ys[index] ?? 0)];
            })
            .join(' ');
    const isCrossingZero = low < 0 && high > 0;
    const zeroY = isCrossingZero ? toY(0) : null;
    const areaFloorY = zeroY ?? plotHeight;
    const firstX = xs.at(0) ?? 0;
    const lastX = xs.at(-1) ?? 0;

    return {
        xs,
        ys,
        linePath: prices.some(point => point.isEstimated === true) ? buildSegmentsPath(false) : linePath,
        estimatedLinePath: buildSegmentsPath(true),
        areaPath: high <= 0 ? '' : [linePath, toCommand('L', lastX, areaFloorY), toCommand('L', firstX, areaFloorY), 'Z'].join(' '),
        baselineY: toY(values.at(0) ?? min),
        zeroY,
        zeroStop: isCrossingZero ? high / (high - low) : null,
        firstX,
        lastX,
        isFlat
    };
};
