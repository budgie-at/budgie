import { sql } from 'drizzle-orm';

import { buildNotRejectedGroupCondition } from './build-not-rejected-group-condition.util';

import type { SQLWrapper } from 'drizzle-orm';

export const buildNotRejectedPairCondition = (leftSyncId: SQLWrapper, rightSyncId: SQLWrapper) =>
    buildNotRejectedGroupCondition(sql`${leftSyncId}, ${rightSyncId}`);
