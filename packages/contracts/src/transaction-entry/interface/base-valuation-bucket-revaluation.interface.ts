import type { BaseValuationBucketUpdateInterface } from './base-valuation-bucket-update.interface';

export interface BaseValuationBucketRevaluationInterface extends BaseValuationBucketUpdateInterface {
    readonly baseExchangeRate: number;
    readonly previousBaseExchangeRate: number;
}
