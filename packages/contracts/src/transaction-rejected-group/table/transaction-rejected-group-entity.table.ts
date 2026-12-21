import { int, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';

import { syncIdentityUniqueIndex } from '../../cloud-sync/utils/sync-identity-unique-index.util';
import { withSyncIdentityColumns } from '../../cloud-sync/utils/with-sync-identity-columns.util';
import { TransactionEntityTable } from '../../transaction/table/transaction-entity.table';

export const TransactionRejectedGroupEntityTable = sqliteTable(
    'transaction_rejected_groups',
    {
        ...withSyncIdentityColumns(),
        transactionId: int('transaction_id', { mode: 'number' })
            .references(() => TransactionEntityTable.id, { onDelete: 'cascade' })
            .notNull(),
        memberSyncIds: text('member_sync_ids').notNull(),
        transferMemberSyncIds: text('transfer_member_sync_ids').notNull()
    },
    ({ memberSyncIds, syncZone, syncId, transactionId }) => [
        syncIdentityUniqueIndex('transaction_rejected_groups', { syncZone, syncId }),
        primaryKey({ columns: [transactionId, memberSyncIds] })
    ]
);
