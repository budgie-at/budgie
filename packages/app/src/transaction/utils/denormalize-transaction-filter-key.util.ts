import { isDefined } from '@rnw-community/shared';

import type { NormalizedTransactionFilterKeyInterface } from '../interface/normalized-transaction-filter-key.interface';
import type { TransactionFilterInterface } from '@budgie/contracts';

export const denormalizeTransactionFilterKey = (key: NormalizedTransactionFilterKeyInterface): TransactionFilterInterface => ({
    types: isDefined(key.types) ? [...key.types] : null,
    date:
        isDefined(key.dateFromMs) || isDefined(key.dateToMs)
            ? {
                  from: isDefined(key.dateFromMs) ? new Date(key.dateFromMs) : null,
                  to: isDefined(key.dateToMs) ? new Date(key.dateToMs) : null
              }
            : null,
    amount: isDefined(key.amountFrom) || isDefined(key.amountTo) ? { from: key.amountFrom, to: key.amountTo } : null,
    categoryIds: isDefined(key.categoryIds) ? [...key.categoryIds] : null,
    accountIds: isDefined(key.accountIds) ? [...key.accountIds] : null,
    tagIds: isDefined(key.tagIds) ? [...key.tagIds] : null
});
