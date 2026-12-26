import { YieldGroupEnum, YieldRangeEnum } from '@budgie/market';
import { expect, it } from '@effect/vitest';

import { YieldChartModeEnum } from '../src/yield/enum/yield-chart-mode.enum';
import { resolveYieldScrubComparison } from '../src/yield/utils/resolve-yield-scrub-comparison.util';

const EMPTY_AMOUNTS = {
    [YieldGroupEnum.STAKING_EARN]: 0,
    [YieldGroupEnum.INTEREST]: 0,
    [YieldGroupEnum.DIVIDENDS]: 0,
    [YieldGroupEnum.DISTRIBUTIONS]: 0,
    [YieldGroupEnum.TAX]: 0
};

const month = (start: string, total: number, isInProgress = false) => ({
    start,
    end: start,
    isInProgress,
    amounts: EMPTY_AMOUNTS,
    estimatedAmounts: EMPTY_AMOUNTS,
    total,
    isEstimated: false
});

const august = month('2026-08-01', 995);
const september = month('2026-09-01', 552);
const october = month('2026-10-01', 100, true);

const summaryOf = (range: YieldRangeEnum, priorTotals: readonly number[] | null) => ({
    key: { range, positionAccountId: null, instrumentId: null, group: null, baseInstrumentId: 1 },
    buckets: [august, september, october],
    priorTotals
});

it('compares a month with the same month a year earlier', () => {
    expect(resolveYieldScrubComparison(summaryOf(YieldRangeEnum.YEAR, [900, 500, 480]), september, YieldChartModeEnum.BARS)).toEqual({
        current: 552,
        previous: 500,
        previousStart: '2025-09-01',
        isSeasonal: false
    });
});

it('falls back to the month before without income a year earlier or outside the year range', () => {
    const expected = { current: 552, previous: 995, previousStart: '2026-08-01', isSeasonal: true };

    expect(resolveYieldScrubComparison(summaryOf(YieldRangeEnum.YEAR, [0, 0, 0]), september, YieldChartModeEnum.BARS)).toEqual(expected);
    expect(resolveYieldScrubComparison(summaryOf(YieldRangeEnum.QUARTER, [900, 500, 480]), september, YieldChartModeEnum.BARS)).toEqual(
        expected
    );
});

it('does not compare a month in progress', () => {
    expect(resolveYieldScrubComparison(summaryOf(YieldRangeEnum.YEAR, [900, 500, 480]), october, YieldChartModeEnum.BARS)).toBeNull();
});
