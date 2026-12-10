import { isDefined } from '@rnw-community/shared';

import { databaseQueryFamily } from '../../@generic/utils/database-query-family.util';

import type { AppServices } from '../../@generic/runtime/app.runtime';
import type { NormalizedTransactionFilterKeyInterface } from '../interface/normalized-transaction-filter-key.interface';
import type { TransactionFilterInterface } from '@budgie/contracts';
import type { SQLiteTable } from 'drizzle-orm/sqlite-core';
import type * as Context from 'effect/Context';
import type * as Effect from 'effect/Effect';

const normalizeTransactionFilterKey = (filters: TransactionFilterInterface): NormalizedTransactionFilterKeyInterface => ({
    types: filters.types,
    dateFromMs: filters.date?.from?.getTime() ?? null,
    dateToMs: filters.date?.to?.getTime() ?? null,
    amountFrom: filters.amount?.from ?? null,
    amountTo: filters.amount?.to ?? null,
    categoryIds: filters.categoryIds,
    accountIds: filters.accountIds,
    tagIds: filters.tagIds
});

const denormalizeTransactionFilterKey = (key: NormalizedTransactionFilterKeyInterface): TransactionFilterInterface => ({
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

export const transactionFilterQueryFamily = <ExtraKey, Identifier extends AppServices, Shape, A, E>(
    tables: readonly SQLiteTable[],
    service: Context.Key<Identifier, Shape>,
    query: (service: Shape, filters: TransactionFilterInterface, extra: ExtraKey) => Effect.Effect<A, E, AppServices>
) => {
    const family = databaseQueryFamily(
        tables,
        service,
        (resolvedService, [filtersKey, extra]: readonly [NormalizedTransactionFilterKeyInterface, ExtraKey]) =>
            query(resolvedService, denormalizeTransactionFilterKey(filtersKey), extra)
    );

    return (filters: TransactionFilterInterface, extra: ExtraKey) => family([normalizeTransactionFilterKey(filters), extra]);
};
