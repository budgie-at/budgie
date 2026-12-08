import type { RecognisedSplitAdjustmentInterface } from './recognised-split-adjustment.interface';

export interface SplitAllocationInterface {
    readonly recognised: readonly RecognisedSplitAdjustmentInterface[];
    readonly settledRecognised: readonly RecognisedSplitAdjustmentInterface[];
    readonly shortfalls: readonly number[];
}
