import { isDefined, isPositiveNumber } from '@rnw-community/shared';

import type { RunwayHistoryPointInterface } from '../interface/runway-history-point.interface';

const SPIKE_MULTIPLIER = 1.5;

export const findRunwaySpike = (series: readonly RunwayHistoryPointInterface[], burn: number): RunwayHistoryPointInterface | null => {
    const peakRow = series.reduce<RunwayHistoryPointInterface | null>(
        (peak, row) => (isDefined(peak) && peak.expense >= row.expense ? peak : row),
        null
    );

    return isDefined(peakRow) && isPositiveNumber(burn) && peakRow.expense > SPIKE_MULTIPLIER * burn ? peakRow : null;
};
