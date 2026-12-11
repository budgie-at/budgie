import type { CategorizeInboxClusterInterface, CategorizeInboxRowInterface } from '@budgie/categorization';

export interface CategorizeInboxClustersDataInterface {
    readonly rows: CategorizeInboxRowInterface[];
    readonly transactionIds: number[];
    readonly clusters: CategorizeInboxClusterInterface[];
}
