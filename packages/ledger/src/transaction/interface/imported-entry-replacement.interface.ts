import type { TransactionEntryCreateEntityInterface } from '@budgie/contracts';

export interface ImportedEntryReplacementInterface {
    readonly transactionId: number;
    readonly entries: readonly TransactionEntryCreateEntityInterface[];
}
