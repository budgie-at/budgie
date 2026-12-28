import { CategorySourceEnum, TransactionEntryKindEnum, convertToMicroUnits } from '@budgie/contracts';

import type { TransactionEntryCreateEntityInterface, TransactionEntryCreateInputInterface } from '@budgie/contracts';
import type { EntryBaseValuationInterface } from '@budgie/market';

export const transactionMapEntryInputToCreateEntity = (
    entry: TransactionEntryCreateInputInterface,
    transactionId: number,
    valuation?: EntryBaseValuationInterface
): TransactionEntryCreateEntityInterface => ({
    transactionId,
    accountId: entry.accountId,
    categoryId: entry.categoryId,
    categorySource: entry.categorySource ?? CategorySourceEnum.USER,
    mccCategoryId: entry.mccCategoryId,
    type: entry.type,
    kind: entry.kind ?? TransactionEntryKindEnum.PRIMARY,
    amount: convertToMicroUnits(entry.amount),
    externalId: entry.externalId ?? null,
    exchangeRate: entry.exchangeRate ?? 1,
    baseInstrumentId: valuation?.baseInstrumentId ?? entry.baseInstrumentId ?? null,
    baseExchangeRate: valuation?.baseExchangeRate ?? entry.baseExchangeRate ?? null,
    baseAmount: valuation?.baseAmount ?? entry.baseAmount ?? null,
    quotedInstrumentId: entry.quotedInstrumentId ?? null,
    quotedAmount: entry.quotedAmount ?? null,
    quotedUnitPrice: entry.quotedUnitPrice ?? null,
    operationInstrumentId: entry.operationInstrumentId ?? null,
    operationAmount: entry.operationAmount ?? null,
    toIban: entry.toIban ?? null,
    providerBalance: entry.providerBalance ?? null,
    originalTransactionId: null
});
