import { YieldRangeEnum } from '@budgie/market';

import { isDefined, isPositiveNumber } from '@rnw-community/shared';

import { YieldChartModeEnum } from '../enum/yield-chart-mode.enum';

import type { YieldScrubComparisonInterface } from '../interface/yield-scrub-comparison.interface';
import type { YieldBucketInterface, YieldSummaryInterface } from '@budgie/market';

const YEAR_LENGTH = 4;

const sumTotals = (totals: readonly number[]) => totals.reduce((sum, total) => sum + total, 0);

export const resolveYieldScrubComparison = (
    summary: Pick<YieldSummaryInterface, 'key' | 'buckets' | 'priorTotals'>,
    bucket: YieldBucketInterface,
    mode: YieldChartModeEnum
): YieldScrubComparisonInterface | null => {
    const index = summary.buckets.indexOf(bucket);

    if (mode === YieldChartModeEnum.RUNNING_TOTAL) {
        const { priorTotals } = summary;

        return isDefined(priorTotals) && index < priorTotals.length
            ? {
                  current: sumTotals(summary.buckets.slice(0, index + 1).map(item => item.total)),
                  previous: sumTotals(priorTotals.slice(0, index + 1)),
                  previousStart: null,
                  isSeasonal: false
              }
            : null;
    }

    if (bucket.isInProgress) {
        return null;
    }

    const lastYearTotal = summary.key.range === YieldRangeEnum.YEAR ? summary.priorTotals?.at(index) : null;

    if (isPositiveNumber(lastYearTotal)) {
        const lastYear = Number(bucket.start.slice(0, YEAR_LENGTH)) - 1;

        return {
            current: bucket.total,
            previous: lastYearTotal,
            previousStart: `${lastYear}${bucket.start.slice(YEAR_LENGTH)}`,
            isSeasonal: false
        };
    }

    const previousBucket = index > 0 ? (summary.buckets.at(index - 1) ?? null) : null;

    return isDefined(previousBucket)
        ? { current: bucket.total, previous: previousBucket.total, previousStart: previousBucket.start, isSeasonal: true }
        : null;
};
