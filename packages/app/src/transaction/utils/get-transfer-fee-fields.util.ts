import { TransactionEntryTypeEnum } from '@budgie/contracts';
import { getTransactionFeeEntries } from '@budgie/ledger';

import type { TransactionEntryCreateInputInterface } from '@budgie/contracts';

export const getTransferFeeFields = (entries: readonly TransactionEntryCreateInputInterface[]) => {
    const destination = entries.find(entry => entry.type === TransactionEntryTypeEnum.DEBIT);

    return getTransactionFeeEntries(entries).map(entry => ({
        entry,
        index: entries.indexOf(entry),
        isDestination: entry.accountId === destination?.accountId
    }));
};
