import { databaseQueryFamily } from '../../@generic/utils/database-query-family.util';

import { denormalizeTransactionFilterKey } from './denormalize-transaction-filter-key.util';
import { normalizeTransactionFilterKey } from './normalize-transaction-filter-key.util';

import type { AppServices } from '../../@generic/runtime/app.runtime';
import type { NormalizedTransactionFilterKeyInterface } from '../interface/normalized-transaction-filter-key.interface';
import type { TransactionFilterInterface } from '@budgie/contracts';
import type { SQLiteTable } from 'drizzle-orm/sqlite-core';
import type * as Context from 'effect/Context';
import type * as Effect from 'effect/Effect';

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
