import { buildTransferEntries } from '@budgie/ledger';

import { isDefined, isPositiveNumber } from '@rnw-community/shared';

import { UNVALUED_ENTRY } from '../constant/unvalued-entry.constant';

import { applyTransferDestinationAmount } from './apply-transfer-destination-amount.util';
import { withEntryAmount } from './entry-with-local-id.util';

import type { TransactionEntryCreateInputInterface } from '@budgie/contracts';

export const buildTransferFormEntries = (
    storedEntries: readonly TransactionEntryCreateInputInterface[],
    transfer: Parameters<typeof buildTransferEntries>[0],
    destinationAmount: number
): TransactionEntryCreateInputInterface[] =>
    applyTransferDestinationAmount(buildTransferEntries(transfer), destinationAmount)
        .filter(({ accountId }) => isPositiveNumber(accountId))
        .map(entry => {
            const keptEntry = storedEntries.find(({ accountId, type }) => type === entry.type && accountId === entry.accountId);

            return isDefined(keptEntry) ? { ...withEntryAmount(keptEntry, entry.amount), ...UNVALUED_ENTRY } : entry;
        });
