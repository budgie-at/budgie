import { sql } from 'drizzle-orm';
import { SQLiteDialect } from 'drizzle-orm/sqlite-core';

import { buildNotRejectedGroupCondition } from './build-not-rejected-group-condition.util';

export const buildNotRejectedGroupSql = (memberSyncIdsSql: string): string =>
    new SQLiteDialect().sqlToQuery(buildNotRejectedGroupCondition(sql.raw(memberSyncIdsSql))).sql;
