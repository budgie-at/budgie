import { describe, expect, it } from '@effect/vitest';

import { buildMarketChartGeometry } from '../src/market-data/utils/build-market-chart-geometry.util';

const WIDTH = 112;
const HEIGHT = 148;
const MIDDLE_Y = 74;
const build = (values: readonly number[], isLastPartial = false) =>
    buildMarketChartGeometry(
        values.map((price, index) => ({
            price,
            priceDate: `2026-0${index + 1}-01`,
            isEstimated: isLastPartial && index === values.length - 1
        })),
        WIDTH,
        HEIGHT,
        0.5
    );

describe('buildMarketChartGeometry for signed monthly values', () => {
    it('draws a zero line between a deficit and a surplus and puts a zero month on it', () => {
        const { ys, zeroY, zeroStop, isFlat } = build([-100, 0, 100]);

        expect(ys).toEqual([124, MIDDLE_Y, 24]);
        expect(zeroY).toBe(MIDDLE_Y);
        expect(zeroStop).toBe(0.5);
        expect(isFlat).toBe(false);
    });

    it.each([[[0, 0, 0]], [[250, 250, 250]], [[-250, -250, -250]]])('keeps the flat series %p in the middle', values => {
        const { ys, zeroY, isFlat } = build(values);

        expect(ys).toEqual([MIDDLE_Y, MIDDLE_Y, MIDDLE_Y]);
        expect(zeroY).toBeNull();
        expect(isFlat).toBe(true);
    });

    it('draws deficits alone without a fill or a zero line', () => {
        const { ys, areaPath, zeroY } = build([-100, -300]);

        expect(ys[0]).toBeLessThan(ys[1]);
        expect(areaPath).toBe('');
        expect(zeroY).toBeNull();
    });

    it('does not stretch a small difference over the whole plot', () => {
        const [first, second] = build([1000, 1020]).ys;

        expect(first - second).toBeGreaterThan(0);
        expect(first - second).toBeLessThan(5);
    });

    it('dashes only the segment that ends in the partial month', () => {
        expect(build([-100, 0, 100], true)).toMatchObject({
            linePath: 'M6,124 L56,74',
            estimatedLinePath: 'M56,74 L106,24'
        });
    });
});
