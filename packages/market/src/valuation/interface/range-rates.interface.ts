import type { SyncRangeRatesInterface } from './sync-range-rates.interface';
import type { Db, DbError } from '@budgie/contracts';
import type * as Effect from 'effect/Effect';

export interface RangeRatesInterface {
    readonly sync?: SyncRangeRatesInterface;
    readonly rate: (sourceInstrumentId: number, targetInstrumentId: number, rateDate: string) => Effect.Effect<number | null, DbError, Db>;
    readonly datedRate: (
        sourceInstrumentId: number,
        targetInstrumentId: number,
        rateDate: string
    ) => Effect.Effect<number | null, DbError, Db>;
    readonly usdtBridgedRate: (
        instrumentId: number,
        baseInstrumentId: number,
        rateDate: string
    ) => Effect.Effect<number | null, DbError, Db>;
    readonly rateDayOnOrBefore: (
        sourceInstrumentId: number,
        targetInstrumentId: number,
        rateDate: string
    ) => Effect.Effect<string | null, DbError, Db>;
}
