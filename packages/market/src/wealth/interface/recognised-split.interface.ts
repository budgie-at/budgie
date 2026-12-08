import type { DailyUnitsInterface } from '../../valuation/interface/daily-units.interface';

export interface RecognisedSplitInterface {
    readonly eventDate: string;
    readonly value: number;
    readonly units: number;
    readonly postSplitBasisEntries: readonly DailyUnitsInterface[];
}
