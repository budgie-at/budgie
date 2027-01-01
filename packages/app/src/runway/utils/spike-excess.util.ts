import { percentile } from './percentile.util';

const MEDIAN_RANK = 0.5;
const MAD_TO_STANDARD_DEVIATION = 1.4826;
const SPIKE_FENCE_WIDTH = 3;
const COMPARED_MONTHS = 6;

const excessAboveFence = (values: readonly number[]): number[] =>
    values.map((value, index) => {
        const start = Math.max(Math.min(index, values.length - COMPARED_MONTHS), 0);
        const followingValues = values.slice(start, start + COMPARED_MONTHS);
        const median = percentile(followingValues, MEDIAN_RANK);
        const medianAbsoluteDeviation = percentile(
            followingValues.map(followingValue => Math.abs(followingValue - median)),
            MEDIAN_RANK
        );
        const fence = median + SPIKE_FENCE_WIDTH * Math.max(MAD_TO_STANDARD_DEVIATION * medianAbsoluteDeviation, median);

        return Math.max(value - fence, 0);
    });

export const spikeExcess = (values: readonly number[], newestMonthWeight: number): number[] => {
    const previousExcess = excessAboveFence(values.slice(0, -1));

    return excessAboveFence(values).map((excess, index) => {
        const previous = previousExcess.at(index) ?? excess;

        return previous + (excess - previous) * newestMonthWeight;
    });
};
