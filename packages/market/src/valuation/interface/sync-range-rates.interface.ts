import type { InstrumentEntityInterface } from '@budgie/contracts';

export interface SyncRangeRatesInterface {
    readonly fromDate: string;
    readonly toDate: string;
    readonly isPreloaded: (instrumentId: number) => boolean;
    readonly instrumentById: (id: number) => InstrumentEntityInterface | undefined;
    readonly instrumentByCode: (code: string) => InstrumentEntityInterface | undefined;
    readonly rate: (sourceInstrumentId: number, targetInstrumentId: number, rateDate: string) => number | null;
    readonly datedRate: (sourceInstrumentId: number, targetInstrumentId: number, rateDate: string) => number | null;
    readonly usdtBridgedRate: (instrumentId: number, baseInstrumentId: number, rateDate: string) => number | null;
    readonly rateDayOnOrBefore: (sourceInstrumentId: number, targetInstrumentId: number, rateDate: string) => string | null;
    readonly resolveRates: (sourceInstrumentId: number, targetInstrumentId: number, days: readonly string[]) => Float64Array;
    readonly resolveDatedMask: (sourceInstrumentId: number, targetInstrumentId: number, days: readonly string[]) => Uint8Array;
    readonly resolveUsdtBridgedRates: (
        instrumentId: number,
        baseInstrumentId: number,
        days: readonly string[],
        startEpochDay: number
    ) => Float64Array;
}
