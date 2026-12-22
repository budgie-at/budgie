export const SYNC_WAITING_MERGES_SQL = `SELECT w.sync_id FROM sync_pending w WHERE w.missing_record_type = 'transactions'
    AND NOT EXISTS (SELECT 1 FROM transactions m WHERE m.sync_id = w.sync_id AND m.deleted_at IS NULL)
    AND NOT EXISTS (SELECT 1 FROM sync_outbox o WHERE o.sync_id = w.sync_id AND o.operation = 'DELETE')`;
