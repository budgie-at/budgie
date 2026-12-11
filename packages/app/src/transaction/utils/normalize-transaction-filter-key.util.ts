import type { NormalizedTransactionFilterKeyInterface } from '../interface/normalized-transaction-filter-key.interface';
import type { TransactionFilterInterface } from '@budgie/contracts';

export const normalizeTransactionFilterKey = (filters: TransactionFilterInterface): NormalizedTransactionFilterKeyInterface => ({
    types: filters.types,
    dateFromMs: filters.date?.from?.getTime() ?? null,
    dateToMs: filters.date?.to?.getTime() ?? null,
    amountFrom: filters.amount?.from ?? null,
    amountTo: filters.amount?.to ?? null,
    categoryIds: filters.categoryIds,
    accountIds: filters.accountIds,
    tagIds: filters.tagIds
});
