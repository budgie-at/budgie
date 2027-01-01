import {
    CategorySourceEnum,
    PERSONAL_SYNC_ZONE,
    TransactionEntryKindEnum,
    TransactionEntryTypeEnum,
    TransactionTypeEnum
} from '@budgie/contracts';

import type { AccountWithInstrumentEntityInterface, TransactionWithRelationsEntityInterface } from '@budgie/contracts';

const TIMESTAMP = new Date('2026-10-10T12:00:00Z');

export const buildIncomingTransaction = (
    account: AccountWithInstrumentEntityInterface,
    overrides: Partial<TransactionWithRelationsEntityInterface> = {}
): TransactionWithRelationsEntityInterface => ({
    id: 7,
    createdAt: TIMESTAMP,
    updatedAt: TIMESTAMP,
    deletedAt: null,
    syncId: 'transaction-sync-id',
    syncZone: PERSONAL_SYNC_ZONE,
    type: TransactionTypeEnum.ADJUSTMENT,
    title: 'Balance adjustment',
    externalId: null,
    operatedAt: TIMESTAMP,
    comment: '',
    toAccountId: account.id,
    fromAccountId: null,
    exchangeRate: 1,
    externalSource: null,
    updatedBy: null,
    needsEmbedding: false,
    refundAutoPairDisabled: false,
    importFingerprint: null,
    consolidationParentTransactionId: null,
    consolidationType: null,
    fundAccountId: null,
    yieldKind: null,
    yieldSourceAccountId: null,
    operatedWeekday: 6,
    operatedMinuteOfDay: 720,
    entries: [
        {
            id: 1,
            createdAt: TIMESTAMP,
            updatedAt: TIMESTAMP,
            deletedAt: null,
            syncId: 'entry-sync-id',
            syncZone: PERSONAL_SYNC_ZONE,
            type: TransactionEntryTypeEnum.DEBIT,
            kind: TransactionEntryKindEnum.PRIMARY,
            accountId: account.id,
            categoryId: null,
            categorySource: CategorySourceEnum.USER,
            mccCategoryId: null,
            sequence: 0,
            transactionId: 7,
            amount: 25_000_000,
            externalId: null,
            exchangeRate: 1,
            baseInstrumentId: null,
            baseExchangeRate: null,
            baseAmount: null,
            quotedInstrumentId: null,
            quotedAmount: null,
            quotedUnitPrice: null,
            operationInstrumentId: null,
            operationAmount: null,
            toIban: null,
            providerBalance: null,
            originalTransactionId: null,
            account,
            category: null,
            mccCategory: null
        }
    ],
    debtEvents: [],
    fromAccount: null,
    toAccount: account,
    receipt: null,
    transactionTags: [],
    ...overrides
});
