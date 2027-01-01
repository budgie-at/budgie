import type { RunwaySeriesRowInterface } from '@budgie/contracts';

export interface RunwayHistoryPointInterface extends Pick<RunwaySeriesRowInterface, 'month' | 'expense'> {
    readonly income: number | null;
}
