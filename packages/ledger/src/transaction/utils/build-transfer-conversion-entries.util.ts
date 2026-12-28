import { CategorySourceEnum, TransactionEntryKindEnum, TransactionEntryTypeEnum } from '@budgie/contracts';

import type { TransferConversionEntryType } from '../interface/transfer-conversion-entry.type';
import type { TransferConversionResultInterface } from '../interface/transfer-conversion-result.interface';

export const buildTransferConversionEntries = (conversion: TransferConversionResultInterface): TransferConversionEntryType[] => {
    const { transactionId, isExpense } = conversion;
    const principal = {
        transactionId,
        kind: TransactionEntryKindEnum.PRIMARY,
        categoryId: null,
        categorySource: CategorySourceEnum.USER,
        mccCategoryId: null,
        externalId: null,
        exchangeRate: 1,
        toIban: null
    };

    return [
        {
            ...principal,
            accountId: conversion.creditAccountId,
            type: TransactionEntryTypeEnum.CREDIT,
            amount: conversion.creditAmount,
            ...(isExpense && conversion.operation)
        },
        {
            ...principal,
            accountId: conversion.debitAccountId,
            type: TransactionEntryTypeEnum.DEBIT,
            amount: conversion.debitAmount,
            ...(!isExpense && conversion.operation)
        },
        ...conversion.feeEntries.map(entry => ({
            transactionId,
            accountId: entry.accountId,
            type: TransactionEntryTypeEnum.FEE,
            kind: TransactionEntryKindEnum.PRIMARY,
            amount: entry.amount,
            categoryId: entry.categoryId,
            categorySource: entry.categorySource,
            mccCategoryId: entry.mccCategoryId,
            externalId: entry.externalId,
            exchangeRate: entry.exchangeRate,
            toIban: entry.toIban
        }))
    ];
};
