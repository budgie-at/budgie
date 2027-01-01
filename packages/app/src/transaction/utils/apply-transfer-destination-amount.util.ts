import { TransactionEntryTypeEnum } from '@budgie/contracts';

import { withEntryAmount } from './entry-with-local-id.util';

import type { TransactionEntryCreateInputInterface } from '@budgie/contracts';

export const applyTransferDestinationAmount = (
    entries: TransactionEntryCreateInputInterface[],
    destinationAmount: number
): TransactionEntryCreateInputInterface[] =>
    entries.map(entry => (entry.type === TransactionEntryTypeEnum.DEBIT ? withEntryAmount(entry, destinationAmount) : entry));
