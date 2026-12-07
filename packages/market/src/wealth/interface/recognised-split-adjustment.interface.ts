import type { DailyUnitsInterface } from '../../valuation/interface/daily-units.interface';

export interface RecognisedSplitAdjustmentInterface {
    readonly entryId: number;
    readonly day: string;
    readonly splitDay: string;
    readonly ratio: number;
    readonly units: number;
    readonly postSplitBasisEntries: readonly DailyUnitsInterface[];
}
