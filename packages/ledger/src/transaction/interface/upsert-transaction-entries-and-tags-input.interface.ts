import type { TransactionEntryEntityInterface, TransactionUpdateServiceInputInterface } from '@budgie/contracts';

export interface UpsertTransactionEntriesAndTagsInputInterface {
    readonly transactionId: number;
    readonly storedEntries: readonly TransactionEntryEntityInterface[];
    readonly input: TransactionUpdateServiceInputInterface;
    readonly operatedAt: Date;
    readonly isConsolidated: boolean;
}
