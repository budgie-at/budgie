import { TransactionEntryTypeEnum, TransactionTypeEnum } from '@budgie/contracts';

import type { TransactionCreateInputInterface } from '@budgie/contracts';

export const buildInput = (accountId: number): TransactionCreateInputInterface => ({
    type: TransactionTypeEnum.EXPENSE,
    title: 'SPAR MARKET',
    comment: '',
    externalId: null,
    operatedAt: new Date('2026-06-02T12:00:00.000Z'),
    toAccountId: null,
    fromAccountId: accountId,
    exchangeRate: 1,
    externalSource: null,
    updatedBy: null,
    amount: 10,
    tagIds: [],
    entries: [{ accountId, categoryId: null, mccCategoryId: null, type: TransactionEntryTypeEnum.CREDIT, amount: 10 }]
});
