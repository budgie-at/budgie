import type { PriceLookupType } from '../type/price-lookup.type';
import type { SyncPriceSeriesInterface } from './sync-price-series.interface';
import type { Db, DbError } from '@budgie/contracts';
import type * as Effect from 'effect/Effect';

export interface PriceSeriesInterface {
    readonly sync?: SyncPriceSeriesInterface;
    readonly days: readonly string[];
    readonly prices: readonly number[];
    readonly carryDays: number;
    readonly isNearest: boolean;
    readonly isEstimable: boolean;
    readonly isPegged: boolean;
    readonly quoteToBase: PriceLookupType;
    readonly bridgePrice: PriceLookupType;
    readonly fallbackPrice: PriceLookupType;
    readonly hasDatedRate: (day: string, sourceDay: string | null) => Effect.Effect<boolean, DbError, Db>;
    readonly lastBridgeDay: (day: string) => Effect.Effect<string | null, DbError, Db>;
}
