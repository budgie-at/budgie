import type { RecognisedSplitAdjustmentInterface } from './recognised-split-adjustment.interface';
import type { WealthSeriesPointInterface } from './wealth-series-point.interface';

export interface WealthAccountSeriesInterface {
    readonly accountId: number;
    readonly instrumentId: number;
    readonly points: readonly WealthSeriesPointInterface[];
    readonly splitAdjustments: readonly RecognisedSplitAdjustmentInterface[];
}
