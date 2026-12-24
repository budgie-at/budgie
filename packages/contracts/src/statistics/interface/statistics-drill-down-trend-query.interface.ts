import type { StatisticsDrillDownBucketInterface } from './statistics-drill-down-bucket.interface';
import type { StatisticsDrillDownQueryInterface } from './statistics-drill-down-query.interface';

export interface StatisticsDrillDownTrendQueryInterface extends StatisticsDrillDownQueryInterface {
    readonly buckets: readonly StatisticsDrillDownBucketInterface[];
}
