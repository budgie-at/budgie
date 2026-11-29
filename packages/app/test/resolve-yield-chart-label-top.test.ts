import { expect, it } from '@effect/vitest';

import { resolveYieldChartLabelTop } from '../src/yield/utils/resolve-yield-chart-label-top.util';

it('places the endpoint label above the line, or below it when it would enter the axis label band', () => {
    expect([resolveYieldChartLabelTop(100), resolveYieldChartLabelTop(20), resolveYieldChartLabelTop(2)]).toEqual([82, 24, 6]);
});
