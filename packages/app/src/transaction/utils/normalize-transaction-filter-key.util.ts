import { isDefined } from '@rnw-community/shared';

import { sortUniqueNumbers } from '../../@generic/utils/sort-unique-numbers.util';
import { sortUniqueStrings } from '../../@generic/utils/sort-unique-strings.util';

import type { NormalizedTransactionFilterKeyInterface } from '../interface/normalized-transaction-filter-key.interface';
import type { TransactionFilterInterface } from '@budgie/contracts';

export const normalizeTransactionFilterKey = (filters: TransactionFilterInterface): NormalizedTransactionFilterKeyInterface => ({
    types: isDefined(filters.types) ? sortUniqueStrings(filters.types) : null,
    dateFromMs: filters.date?.from?.getTime() ?? null,
    dateToMs: filters.date?.to?.getTime() ?? null,
    amountFrom: filters.amount?.from ?? null,
    amountTo: filters.amount?.to ?? null,
    categoryIds: isDefined(filters.categoryIds) ? sortUniqueNumbers(filters.categoryIds) : null,
    accountIds: isDefined(filters.accountIds) ? sortUniqueNumbers(filters.accountIds) : null,
    tagIds: isDefined(filters.tagIds) ? sortUniqueNumbers(filters.tagIds) : null
});
