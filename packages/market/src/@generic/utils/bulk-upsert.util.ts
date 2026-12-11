import { Db } from '@budgie/contracts';
import { getTableColumns, or, sql } from 'drizzle-orm';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';

import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import type { SQL } from 'drizzle-orm';
import type { SQLiteColumn, SQLiteInsertValue, SQLiteTable } from 'drizzle-orm/sqlite-core';

const MAX_BOUND_VARIABLES = 32_766;

export const bulkUpsert = <Table extends SQLiteTable>(
    table: Table,
    target: SQLiteColumn[],
    inputs: SQLiteInsertValue<Table>[],
    set: Record<string, SQL>
) => {
    const columns = getTableColumns(table);
    const rowsPerBatch = Math.floor((MAX_BOUND_VARIABLES - 1) / Object.keys(columns).length);
    const changedCondition = or(...Object.entries(set).map(([columnName, value]) => sql`${columns[columnName]} IS NOT ${value}`));

    return isNotEmptyArray(inputs)
        ? Db.transaction(
              Effect.forEach(
                  Arr.chunksOf(inputs, rowsPerBatch),
                  batch =>
                      Db.query(db =>
                          db
                              .insert(table)
                              .values(batch)
                              .onConflictDoUpdate({
                                  target,
                                  set: { ...set, ...('updatedAt' in columns && { updatedAt: new Date() }) },
                                  ...(isDefined(changedCondition) && { setWhere: changedCondition })
                              })
                      ),
                  { discard: true }
              )
          )
        : Effect.void;
};
