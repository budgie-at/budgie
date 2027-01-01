import {
    TransactionEntryTypeEnum,
    TransactionTypeEnum,
    TransactionWithRelationsEntityInterface,
    isNegativeAdjustmentTransaction,
    isPositiveAdjustmentTransaction,
    convertFromMicroUnits
} from '@budgie/contracts';
import { RuleEvaluationInputInterface } from '@budgie/rules';

import { isIncomingTransferHalf } from './is-incoming-transfer-half.util';
import { sortTransactionTagsByPrimary } from './sort-transaction-tags-by-primary.util';

const calculateAmount = (transaction: TransactionWithRelationsEntityInterface) => {
    if (transaction.type === TransactionTypeEnum.EXPENSE || isNegativeAdjustmentTransaction(transaction)) {
        return transaction.entries.reduce(
            (acc, curr) =>
                curr.type === TransactionEntryTypeEnum.CREDIT || curr.type === TransactionEntryTypeEnum.FEE ? acc + curr.amount : acc,
            0
        );
    }

    if (
        transaction.type === TransactionTypeEnum.INCOME ||
        isPositiveAdjustmentTransaction(transaction) ||
        isIncomingTransferHalf(transaction)
    ) {
        return transaction.entries.reduce((acc, curr) => (curr.type === TransactionEntryTypeEnum.DEBIT ? acc + curr.amount : acc), 0);
    }

    if (transaction.type === TransactionTypeEnum.TRANSFER || transaction.type === TransactionTypeEnum.DEBT) {
        return transaction.entries.reduce((acc, curr) => (curr.type === TransactionEntryTypeEnum.CREDIT ? acc + curr.amount : acc), 0);
    }

    return 0;
};

export const convertTransactionToInput = (transaction: TransactionWithRelationsEntityInterface): RuleEvaluationInputInterface => ({
    ...transaction,
    amount: convertFromMicroUnits(calculateAmount(transaction)),
    tagIds: sortTransactionTagsByPrimary(transaction.transactionTags).map(({ tagId }) => tagId),
    entries: transaction.entries.map(entry => ({
        ...entry,
        amount: convertFromMicroUnits(entry.amount),
        mccCode: entry.mccCategory?.mcc ?? null
    }))
});
