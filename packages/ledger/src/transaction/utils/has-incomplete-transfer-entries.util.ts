import { TransactionEntryKindEnum, TransactionEntryTypeEnum, TransactionTypeEnum } from '@budgie/contracts';

import { isDefined } from '@rnw-community/shared';

import type { TransactionCreateInputInterface, TransactionWithEntriesEntityInterface } from '@budgie/contracts';

export const hasIncompleteTransferEntries = ({
    type,
    fromAccountId,
    toAccountId,
    entries
}: Pick<TransactionCreateInputInterface | TransactionWithEntriesEntityInterface, 'type' | 'fromAccountId' | 'toAccountId' | 'entries'>) => {
    if (type !== TransactionTypeEnum.TRANSFER || !isDefined(fromAccountId) || !isDefined(toAccountId)) {
        return false;
    }

    const hasPrincipal = (accountId: number, entryType: TransactionEntryTypeEnum) =>
        entries.some(
            entry =>
                entry.accountId === accountId &&
                entry.type === entryType &&
                (entry.kind ?? TransactionEntryKindEnum.PRIMARY) === TransactionEntryKindEnum.PRIMARY
        );

    return !hasPrincipal(fromAccountId, TransactionEntryTypeEnum.CREDIT) || !hasPrincipal(toAccountId, TransactionEntryTypeEnum.DEBIT);
};
