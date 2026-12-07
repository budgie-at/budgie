import type { PriceLookupType } from '../type/price-lookup.type';

export interface PriceSeriesInterface {
    readonly days: readonly string[];
    readonly prices: readonly number[];
    readonly carryDays: number;
    readonly isNearest: boolean;
    readonly isEstimable: boolean;
    readonly isPegged: boolean;
    readonly quoteToBase: PriceLookupType;
    readonly bridgePrice: PriceLookupType;
    readonly fallbackPrice: PriceLookupType;
}
