import { sql } from 'drizzle-orm';
import { index, int, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';

import { CURRENT_TIMESTAMP } from '../../@generic/constant/current-timestamp.constant';
import { syncLinkIdIndex } from '../utils/sync-link-id-index.util';
import { systemFieldsColumn } from '../utils/system-fields-column.util';

export const SyncRecordEntityTable = sqliteTable(
    'sync_record',
    {
        syncZone: text('sync_zone').notNull(),
        syncId: text('sync_id').notNull(),
        recordType: text('record_type').notNull(),
        systemFields: systemFieldsColumn('system_fields'),
        payload: text('payload'),
        schemaVersion: int('schema_version', { mode: 'number' }).notNull().default(1),
        updatedAt: int('updated_at', { mode: 'timestamp' }).notNull().default(CURRENT_TIMESTAMP)
    },
    table => [
        primaryKey({ columns: [table.syncZone, table.syncId] }),
        index('sync_record_sync_id_idx').on(table.syncId),
        index('sync_record_record_type_idx').on(table.recordType),
        index('sync_record_updated_at_idx').on(table.updatedAt),
        syncLinkIdIndex('sync_record'),
        index('sync_record_merge_parent_idx')
            .on(sql`json_extract(payload, '$.INTO[0].consolidationParentTransactionSyncId')`)
            .where(sql`sync_zone IN ('OWN', 'WAITING')`)
    ]
);
