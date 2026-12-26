export interface SyncPriceSeriesInterface {
    readonly fromDay: string;
    readonly toDay: string;
    readonly isIdentity: boolean;
    readonly dayEpochs: readonly number[];
    readonly quoteToBase: (day: string) => number | null;
    readonly bridgePrice: (day: string) => number | null;
    readonly fallbackPrice: (day: string) => number | null;
    readonly hasDatedRate: (day: string, sourceDay: string | null) => boolean;
    readonly resolveQuoteToBase: (days: readonly string[]) => Float64Array | null;
    readonly resolveBridgePrice: (days: readonly string[], startEpochDay: number) => Float64Array | null;
    readonly resolveFallbackPrice: (days: readonly string[]) => Float64Array | null;
    readonly resolveHasDatedRate: (days: readonly string[], isSampleBased: boolean) => Uint8Array | null;
}
