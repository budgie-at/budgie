import type { TransactionEntryCreateEntityInterface, TransactionEntryEntityInterface } from '@budgie/contracts';

export interface ImportedEntryReplacementInterface {
    readonly transactionId: number;
    readonly shouldRebuild: boolean;
    readonly existingEntries: readonly TransactionEntryEntityInterface[];
    readonly entries: readonly TransactionEntryCreateEntityInterface[];
}
