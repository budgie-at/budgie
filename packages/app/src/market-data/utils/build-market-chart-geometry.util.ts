import { isPositiveNumber } from '@rnw-community/shared';

import { MARKET_CHART_PADDING_X } from '../constant/market-chart-padding-x.constant';
import { MARKET_CHART_PLOT_HEIGHT } from '../constant/market-chart-plot-height.constant';

import type { MarketChartGeometryInterface } from '../interface/market-chart-geometry.interface';

const PADDING_Y = 24;
const MIDDLE = 0.5;
const FLAT_RELATIVE_SPAN = 0.01;
const MIN_RELATIVE_HALF_SPAN = 0.005;
const FLAT_SPAN_PADDING = 1.1;

const toCommand = (command: string, x: number, y: number): string => `${command}${x},${y}`;

export const buildMarketChartGeometry = (
    values: readonly number[],
    width: number,
    estimated: readonly boolean[] = []
): MarketChartGeometryInterface => {
    const low = Math.min(...values);
    const high = Math.max(...values);
    const mean = values.reduce((total, value) => total + value, 0) / Math.max(values.length, 1);
    const minHalfSpan = Math.abs(mean) * MIN_RELATIVE_HALF_SPAN;
    const isFlat = high === low || high - low < Math.abs(mean) * FLAT_RELATIVE_SPAN;
    const halfSpan = isFlat ? Math.max(minHalfSpan, Math.max(high - mean, mean - low) * FLAT_SPAN_PADDING) : (high - low) * MIDDLE;
    const min = isFlat ? mean - halfSpan : low;
    const range = halfSpan * 2;
    const drawableWidth = Math.max(width - MARKET_CHART_PADDING_X * 2, 0);
    const drawableHeight = MARKET_CHART_PLOT_HEIGHT - PADDING_Y * 2;
    const lastIndex = Math.max(values.length - 1, 1);
    const toY = (value: number) => PADDING_Y + (1 - (isPositiveNumber(range) ? (value - min) / range : MIDDLE)) * drawableHeight;
    const xs = values.map((_, index) => MARKET_CHART_PADDING_X + (index / lastIndex) * drawableWidth);
    const ys = values.map(toY);
    const linePath = xs.map((x, index) => toCommand(index === 0 ? 'M' : 'L', x, ys[index] ?? 0)).join(' ');
    const isEstimatedSegment = (index: number) => estimated.at(index) === true || estimated.at(index - 1) === true;
    const buildSegmentsPath = (isEstimated: boolean) =>
        xs
            .flatMap((x, index) => {
                if (index === 0 || isEstimatedSegment(index) !== isEstimated) {
                    return [];
                }

                const move =
                    index === 1 || isEstimatedSegment(index - 1) !== isEstimated
                        ? [toCommand('M', xs[index - 1] ?? 0, ys[index - 1] ?? 0)]
                        : [];

                return [...move, toCommand('L', x, ys[index] ?? 0)];
            })
            .join(' ');
    const firstX = xs.at(0) ?? 0;
    const lastX = xs.at(-1) ?? 0;

    return {
        xs,
        ys,
        linePath: estimated.includes(true) ? buildSegmentsPath(false) : linePath,
        estimatedLinePath: buildSegmentsPath(true),
        areaPath: [linePath, toCommand('L', lastX, MARKET_CHART_PLOT_HEIGHT), toCommand('L', firstX, MARKET_CHART_PLOT_HEIGHT), 'Z'].join(
            ' '
        ),
        baselineY: toY(values.at(0) ?? min),
        firstX,
        lastX,
        isFlat
    };
};
