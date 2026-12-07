import { Db } from '@budgie/contracts';
import { getTableColumns, sql, SQL } from 'drizzle-orm';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';

import { isNotEmptyArray } from '@rnw-community/shared';

import type { SQLiteColumn, SQLiteInsertValue, SQLiteTable } from 'drizzle-orm/sqlite-core';

const MAX_BOUND_VARIABLES = 32_766;

export const bulkUpsert = <Table extends SQLiteTable>(
    table: Table,
    target: SQLiteColumn[],
    inputs: SQLiteInsertValue<Table>[],
    updatedColumnNames: (keyof Table['_']['columns'] & string)[]
) => {
    const columns = getTableColumns(table);
    const set = updatedColumnNames.reduce<Record<string, SQL>>((accumulator, columnName) => {
        const column = columns[columnName];
        const excluded = sql.raw(`excluded.${column.name}`);

        return Object.assign(accumulator, { [columnName]: column.notNull ? excluded : sql`COALESCE(${excluded}, ${column})` });
    }, {});
    const rowsPerBatch = Math.floor(MAX_BOUND_VARIABLES / Object.keys(columns).length);

    return isNotEmptyArray(inputs)
        ? Db.transaction(
              Effect.forEach(
                  Arr.chunksOf(inputs, rowsPerBatch),
                  batch =>
                      Db.query(db => {
                          const updateSet = { ...set, ...('updatedAt' in columns && { updatedAt: new Date() }) };

                          return db.insert(table).values(batch).onConflictDoUpdate({ target, set: updateSet });
                      }),
                  { discard: true }
              )
          )
        : Effect.void;
};
