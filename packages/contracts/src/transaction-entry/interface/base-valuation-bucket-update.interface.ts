export interface BaseValuationBucketUpdateInterface {
    readonly rateDate: string;
    readonly sourceInstrumentId: number;
    readonly baseExchangeRate: number | null;
}
