import { TransactionTypeEnum } from '@budgie/contracts';

import { isPositiveNumber } from '@rnw-community/shared';

import { getTransactionCategoryEntries } from './get-transaction-category-entries.util';
import { getTransactionFeeEntries } from './get-transaction-fee-entries.util';

import type { BuildTransferConversionInputInterface } from '../interface/build-transfer-conversion-input.interface';
import type { TransferConversionResultInterface } from '../interface/transfer-conversion-result.interface';

export const buildTransferConversion = ({
    transaction,
    sourceAccountId,
    targetAccountId,
    converted,
    customExchangeRate
}: BuildTransferConversionInputInterface): TransferConversionResultInterface => {
    const [transactionEntry] = getTransactionCategoryEntries(transaction.entries);
    const hasCustomRate = isPositiveNumber(customExchangeRate) && customExchangeRate !== 1;
    const isExpense = transaction.type === TransactionTypeEnum.EXPENSE;
    const [fromAccountId, toAccountId] = isExpense ? [sourceAccountId, targetAccountId] : [targetAccountId, sourceAccountId];
    const convertedAmount = hasCustomRate ? Math.round(transactionEntry.amount / customExchangeRate) : converted.amount;

    return {
        transactionId: transaction.id,
        isExpense,
        creditAccountId: fromAccountId,
        creditAmount: isExpense ? transactionEntry.amount : convertedAmount,
        debitAccountId: toAccountId,
        debitAmount: isExpense ? convertedAmount : transactionEntry.amount,
        exchangeRate: hasCustomRate ? customExchangeRate : converted.exchangeRate,
        fromAccountId,
        operatedAt: transaction.operatedAt,
        toAccountId,
        transactionType: TransactionTypeEnum.TRANSFER,
        feeEntries: getTransactionFeeEntries(transaction.entries),
        operation: {
            externalId: transaction.externalId,
            operationInstrumentId: transactionEntry.operationInstrumentId,
            operationAmount: transactionEntry.operationAmount
        }
    };
};
