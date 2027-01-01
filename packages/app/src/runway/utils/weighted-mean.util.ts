import { isPositiveNumber } from '@rnw-community/shared';

export const weightedMean = (values: readonly number[], weights: readonly number[]): number => {
    const totalWeight = weights.reduce((total, weight) => total + weight, 0);

    return isPositiveNumber(totalWeight) ? values.reduce((total, value, index) => total + value * weights[index], 0) / totalWeight : 0;
};
