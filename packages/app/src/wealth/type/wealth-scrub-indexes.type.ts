import type { WealthRangeEnum } from '../enum/wealth-range.enum';

export type WealthScrubIndexesType = Partial<Record<WealthRangeEnum, number | null>>;
