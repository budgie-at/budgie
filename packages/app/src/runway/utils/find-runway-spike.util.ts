import { isDefined, isPositiveNumber } from '@rnw-community/shared';

import type { RunwaySeriesRowInterface } from '@budgie/contracts';

const SPIKE_MULTIPLIER = 1.5;

export const findRunwaySpike = (series: readonly RunwaySeriesRowInterface[], burn: number): RunwaySeriesRowInterface | null => {
    const peakRow = series.reduce<RunwaySeriesRowInterface | null>(
        (peak, row) => (isDefined(peak) && peak.expense >= row.expense ? peak : row),
        null
    );

    return isDefined(peakRow) && isPositiveNumber(burn) && peakRow.expense > SPIKE_MULTIPLIER * burn ? peakRow : null;
};
