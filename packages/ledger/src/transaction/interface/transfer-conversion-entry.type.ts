import type { TransactionEntryCreateEntityInterface } from '@budgie/contracts';
import type { EntryBaseValuationInterface } from '@budgie/market';

export type TransferConversionEntryType = Omit<TransactionEntryCreateEntityInterface, keyof EntryBaseValuationInterface>;
