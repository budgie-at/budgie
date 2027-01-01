import { percentile } from './percentile.util';

const MEDIAN_RANK = 0.5;
const MAD_TO_STANDARD_DEVIATION = 1.4826;
const SPIKE_FENCE_WIDTH = 3;
const NEIGHBOUR_MONTHS = 6;

const excessAboveNeighbours = (values: readonly number[]): number[] =>
    values.map((value, index) => {
        const start = Math.max(Math.min(index - NEIGHBOUR_MONTHS / 2, values.length - NEIGHBOUR_MONTHS), 0);
        const neighbours = values.slice(start, start + NEIGHBOUR_MONTHS);
        const median = percentile(neighbours, MEDIAN_RANK);
        const medianAbsoluteDeviation = percentile(
            neighbours.map(neighbour => Math.abs(neighbour - median)),
            MEDIAN_RANK
        );
        const fence = median + SPIKE_FENCE_WIDTH * Math.max(MAD_TO_STANDARD_DEVIATION * medianAbsoluteDeviation, median);

        return Math.max(value - fence, 0);
    });

export const spikeExcess = (values: readonly number[], newestMonthWeight: number): number[] => {
    const previousExcess = excessAboveNeighbours(values.slice(0, -1));

    return excessAboveNeighbours(values).map((excess, index) => {
        const previous = previousExcess.at(index) ?? excess;

        return previous + (excess - previous) * newestMonthWeight;
    });
};
