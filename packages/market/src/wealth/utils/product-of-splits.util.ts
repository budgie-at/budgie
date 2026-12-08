import type { SplitType } from '../type/split.type';

export const productOfSplits = (splits: readonly SplitType[]) => splits.reduce((product, split) => product * split.value, 1);
