import { TransactionEntryTypeEnum } from '@budgie/contracts';
import { getTransactionFeeEntries } from '@budgie/ledger';

import { isDefined } from '@rnw-community/shared';

import type {
    TransactionEntryAssociationEnum,
    TransactionEntryCreateInputInterface,
    TransactionEntryWithRelationsEntityInterface
} from '@budgie/contracts';

export const getTransferFeeFields = (
    entries: readonly TransactionEntryCreateInputInterface[],
    storedEntries: readonly Pick<TransactionEntryWithRelationsEntityInterface, TransactionEntryAssociationEnum.ACCOUNT>[] = []
) => {
    const source = entries.find(entry => entry.type === TransactionEntryTypeEnum.CREDIT);
    const destination = entries.find(entry => entry.type === TransactionEntryTypeEnum.DEBIT);
    const hasPrincipal = isDefined(source) || isDefined(destination);

    return getTransactionFeeEntries(entries).map(entry => {
        const isDestination = entry.accountId === destination?.accountId;
        const thirdAccountId = hasPrincipal && !isDestination && entry.accountId !== source?.accountId ? entry.accountId : null;
        const thirdInstrument = storedEntries.find(({ account }) => account.id === thirdAccountId)?.account.instrument;

        return { entry, index: entries.indexOf(entry), isDestination, thirdAccountId, thirdInstrument };
    });
};
