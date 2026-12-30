import { buildZoneRemovalStatements } from '@budgie/cloud-sync';
import { HOUSEHOLD_SYNC_ZONE, PERSONAL_SYNC_ZONE, SyncDocStoreEnum } from '@budgie/contracts';

/* oxlint-disable lingui/no-unlocalized-strings */
export const PORTABLE_COPY_STATEMENTS = [
    "UPDATE migrated.sync_record SET system_fields = NULL, payload = CASE WHEN record_type IN ('Account', 'Budget') THEN payload END",
    `DELETE FROM migrated.sync_pending WHERE EXISTS (SELECT 1 FROM migrated.sync_record WHERE sync_zone = '${SyncDocStoreEnum.OWN}')`,
    ...buildZoneRemovalStatements('migrated.', `NOT IN ('${PERSONAL_SYNC_ZONE}', '${HOUSEHOLD_SYNC_ZONE}')`),
    `UPDATE migrated.transactions SET needs_embedding = 1 WHERE deleted_at IS NULL AND id IN
        (SELECT transaction_id FROM migrated.transaction_entries WHERE deleted_at IS NULL AND category_id IS NOT NULL)`,
    'DELETE FROM migrated.merchant_embeddings',
    'DELETE FROM migrated.comment_embeddings',
    'PRAGMA migrated.writable_schema = RESET',
    'DROP TABLE IF EXISTS migrated.merchant_embedding_vec',
    'DROP TABLE IF EXISTS migrated.comment_embedding_vec',
    'VACUUM migrated'
];
