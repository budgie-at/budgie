import type { AccountEntityInterface, MccCategoryLookupInterface } from '@budgie/contracts';

export interface ImportContextInterface {
    readonly mccCategoryLookupMap: Map<string, MccCategoryLookupInterface | null>;
    readonly existingTransactionIdMap: Map<string, number>;
    readonly deletedExternalIds: ReadonlySet<string>;
    readonly resolvedAccounts: ReadonlyMap<string, AccountEntityInterface>;
}
