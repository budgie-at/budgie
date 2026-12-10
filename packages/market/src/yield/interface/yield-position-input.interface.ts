import type { DailyUnitsInterface } from '../../valuation/interface/daily-units.interface';
import type { LatestPriceInterface } from '../../valuation/interface/latest-price.interface';
import type { PriceSeriesInterface } from '../../valuation/interface/price-series.interface';
import type { YieldFactInterface } from './yield-fact.interface';

export interface YieldPositionInputInterface {
    readonly facts: readonly YieldFactInterface[];
    readonly movements: readonly DailyUnitsInterface[];
    readonly series: PriceSeriesInterface;
    readonly latest: LatestPriceInterface;
    readonly todayDay: string;
    readonly yieldWindowStart: string;
}
