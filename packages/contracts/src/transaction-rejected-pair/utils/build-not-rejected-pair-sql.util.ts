import { sql } from 'drizzle-orm';
import { SQLiteDialect } from 'drizzle-orm/sqlite-core';

import { buildNotRejectedPairCondition } from './build-not-rejected-pair-condition.util';

export const buildNotRejectedPairSql = (leftSyncIdSql: string, rightSyncIdSql: string): string =>
    new SQLiteDialect().sqlToQuery(buildNotRejectedPairCondition(sql.raw(leftSyncIdSql), sql.raw(rightSyncIdSql))).sql;
