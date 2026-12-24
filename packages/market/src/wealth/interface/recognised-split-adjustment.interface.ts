import type { RecognisedSplitInterface } from './recognised-split.interface';

export interface RecognisedSplitAdjustmentInterface {
    readonly entryId: number;
    readonly day: string;
    readonly splitDay: string;
    readonly ratio: number;
    readonly units: number;
    readonly splits: readonly RecognisedSplitInterface[];
}
