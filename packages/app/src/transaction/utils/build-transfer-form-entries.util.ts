import { buildTransferEntries } from '@budgie/ledger';

import { isDefined, isPositiveNumber } from '@rnw-community/shared';

import { applyTransferDestinationAmount } from './apply-transfer-destination-amount.util';

import type { TransactionEntryCreateInputInterface } from '@budgie/contracts';

export const buildTransferFormEntries = (
    storedEntries: readonly TransactionEntryCreateInputInterface[],
    transfer: Parameters<typeof buildTransferEntries>[0],
    destinationAmount: number
): TransactionEntryCreateInputInterface[] =>
    applyTransferDestinationAmount(buildTransferEntries(transfer), destinationAmount)
        .filter(({ accountId }) => isPositiveNumber(accountId))
        .map(entry => {
            const storedEntry = storedEntries.find(({ type }) => type === entry.type);

            return isDefined(storedEntry)
                ? {
                      ...entry,
                      categoryId: storedEntry.categoryId,
                      categorySource: storedEntry.categorySource,
                      mccCategoryId: storedEntry.mccCategoryId
                  }
                : entry;
        });
