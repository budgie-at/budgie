import type {
    CategorizeInboxBuildContextInterface,
    CategorizeInboxClusterInterface,
    CategorizeInboxRowInterface
} from '@budgie/categorization';

export interface CategorizeInboxClustersDataInterface {
    readonly rows: CategorizeInboxRowInterface[];
    readonly context: CategorizeInboxBuildContextInterface;
    readonly transactionIds: readonly number[];
    readonly titleMatchedTransactionIds: readonly number[];
    readonly clusters: CategorizeInboxClusterInterface[];
}
