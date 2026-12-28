import { TransactionTypeEnum } from '@budgie/contracts';

import { isDefined } from '@rnw-community/shared';

import { getTransactionCategoryEntries } from './get-transaction-category-entries.util';

import type { TransactionWithEntriesEntityInterface } from '@budgie/contracts';

export const getTransferSourceAccountId = (transaction: TransactionWithEntriesEntityInterface, targetAccountId: number): number | null => {
    const isExpense = transaction.type === TransactionTypeEnum.EXPENSE;
    const sourceAccountId = isExpense ? transaction.fromAccountId : transaction.toAccountId;
    const isConvertible =
        !isDefined(transaction.deletedAt) &&
        !isDefined(transaction.consolidationType) &&
        !isDefined(transaction.consolidationParentTransactionId) &&
        (isExpense || transaction.type === TransactionTypeEnum.INCOME) &&
        sourceAccountId !== targetAccountId &&
        getTransactionCategoryEntries(transaction.entries).length === 1;

    return isConvertible ? sourceAccountId : null;
};
