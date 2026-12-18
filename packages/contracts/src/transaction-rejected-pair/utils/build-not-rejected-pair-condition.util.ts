import { sql } from 'drizzle-orm';

import { TransactionRejectedPairEntityTable } from '../table/transaction-rejected-pair-entity.table';

import type { SQLWrapper } from 'drizzle-orm';

export const buildNotRejectedPairCondition = (leftSyncId: SQLWrapper, rightSyncId: SQLWrapper) =>
    sql`NOT EXISTS (SELECT 1 FROM ${TransactionRejectedPairEntityTable} WHERE ${TransactionRejectedPairEntityTable.firstSyncId} = MIN(${leftSyncId}, ${rightSyncId}) AND ${TransactionRejectedPairEntityTable.secondSyncId} = MAX(${leftSyncId}, ${rightSyncId}))`;
