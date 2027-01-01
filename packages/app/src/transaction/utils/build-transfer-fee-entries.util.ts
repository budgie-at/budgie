import { getTransactionFeeEntries } from '@budgie/ledger';

import { UNVALUED_ENTRY } from '../constant/unvalued-entry.constant';

import type { TransactionEntryCreateInputInterface } from '@budgie/contracts';
import type { buildTransferEntries } from '@budgie/ledger';

export const buildTransferFeeEntries = (
    entries: readonly TransactionEntryCreateInputInterface[],
    { fromAccountId, toAccountId }: Pick<Parameters<typeof buildTransferEntries>[0], 'fromAccountId' | 'toAccountId'>,
    { isFeeOnDestination, storedFromAccountId }: { readonly isFeeOnDestination: boolean; readonly storedFromAccountId: number | null }
): TransactionEntryCreateInputInterface[] => {
    const fees = getTransactionFeeEntries(entries);

    return fees.map(entry => ({
        ...entry,
        ...UNVALUED_ENTRY,
        accountId: isFeeOnDestination && (fees.length === 1 || entry.accountId !== storedFromAccountId) ? toAccountId : fromAccountId
    }));
};
