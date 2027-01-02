import { UNVALUED_ENTRY } from '../constant/unvalued-entry.constant';

import { getTransferFeeFields } from './get-transfer-fee-fields.util';

import type { TransactionEntryCreateInputInterface } from '@budgie/contracts';
import type { buildTransferEntries } from '@budgie/ledger';

export const buildTransferFeeEntries = (
    entries: readonly TransactionEntryCreateInputInterface[],
    { fromAccountId, toAccountId }: Pick<Parameters<typeof buildTransferEntries>[0], 'fromAccountId' | 'toAccountId'>
): TransactionEntryCreateInputInterface[] =>
    getTransferFeeFields(entries).map(({ entry, isDestination, thirdAccountId }) => ({
        ...entry,
        ...UNVALUED_ENTRY,
        accountId: thirdAccountId ?? (isDestination ? toAccountId : fromAccountId)
    }));
