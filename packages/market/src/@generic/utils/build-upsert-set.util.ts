import { getTableColumns, sql } from 'drizzle-orm';

import type { SQL } from 'drizzle-orm';
import type { SQLiteTable } from 'drizzle-orm/sqlite-core';

export const buildUpsertSet = <Table extends SQLiteTable>(
    table: Table,
    replacedColumnNames: readonly (keyof Table['_']['columns'] & string)[],
    coalescedColumnNames: readonly (keyof Table['_']['columns'] & string)[]
) => {
    const columns = getTableColumns(table);
    const excluded = (columnName: keyof Table['_']['columns'] & string) => sql.raw(`excluded.${columns[columnName].name}`);
    const set: Record<string, SQL> = {};

    for (const columnName of replacedColumnNames) {
        set[columnName] = excluded(columnName);
    }

    for (const columnName of coalescedColumnNames) {
        set[columnName] = sql`COALESCE(${excluded(columnName)}, ${columns[columnName]})`;
    }

    return set;
};
