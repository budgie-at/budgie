import { index, int, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';

import { syncIdentityUniqueIndex } from '../../cloud-sync/utils/sync-identity-unique-index.util';
import { withSyncIdentityColumns } from '../../cloud-sync/utils/with-sync-identity-columns.util';
import { TransactionEntityTable } from '../../transaction/table/transaction-entity.table';

export const TransactionRejectedPairEntityTable = sqliteTable(
    'transaction_rejected_pairs',
    {
        ...withSyncIdentityColumns(),
        transactionId: int('transaction_id', { mode: 'number' })
            .references(() => TransactionEntityTable.id, { onDelete: 'cascade' })
            .notNull(),
        firstSyncId: text('first_sync_id').notNull(),
        secondSyncId: text('second_sync_id').notNull()
    },
    ({ firstSyncId, secondSyncId, syncZone, syncId, transactionId }) => [
        syncIdentityUniqueIndex('transaction_rejected_pairs', { syncZone, syncId }),
        primaryKey({ columns: [firstSyncId, secondSyncId] }),
        index('transaction_rejected_pairs_transaction_idx').on(transactionId)
    ]
);
