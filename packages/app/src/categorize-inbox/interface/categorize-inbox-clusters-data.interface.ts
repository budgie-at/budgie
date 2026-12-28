import type { CategorizeInboxClusterInterface, CategorizeInboxRowInterface } from '@budgie/categorization';

export interface CategorizeInboxClustersDataInterface {
    readonly rows: CategorizeInboxRowInterface[];
    readonly transactionIds: readonly number[];
    readonly titleMatchedTransactionIds: readonly number[];
    readonly clusters: CategorizeInboxClusterInterface[];
}
