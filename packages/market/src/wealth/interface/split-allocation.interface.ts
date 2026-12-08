import type { RecognisedSplitAdjustmentInterface } from './recognised-split-adjustment.interface';

export interface SplitAllocationInterface {
    readonly recognised: readonly RecognisedSplitAdjustmentInterface[];
    readonly shortfalls: readonly number[];
}
