import { buildTransferEntries } from '@budgie/ledger';

import { isDefined, isPositiveNumber } from '@rnw-community/shared';

import { applyTransferDestinationAmount } from './apply-transfer-destination-amount.util';

import type { TransactionEntryCreateInputInterface } from '@budgie/contracts';

export const buildTransferFormEntries = (
    keptEntries: readonly TransactionEntryCreateInputInterface[],
    transfer: Parameters<typeof buildTransferEntries>[0],
    destinationAmount: number
): TransactionEntryCreateInputInterface[] =>
    applyTransferDestinationAmount(buildTransferEntries(transfer), destinationAmount)
        .filter(({ accountId }) => isPositiveNumber(accountId))
        .map(entry => {
            const keptEntry = keptEntries.find(({ type }) => type === entry.type);

            return isDefined(keptEntry) ? { ...keptEntry, accountId: entry.accountId, amount: entry.amount } : entry;
        });
