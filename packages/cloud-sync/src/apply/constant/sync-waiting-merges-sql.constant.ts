import { SYNC_ANY_ZONE_SQL } from './sync-any-zone-sql.constant';

export const SYNC_WAITING_MERGES_SQL = `SELECT w.sync_id FROM sync_pending w
    WHERE NOT EXISTS (SELECT 1 FROM transactions m WHERE m.sync_zone = w.sync_zone AND m.sync_id = w.sync_id AND m.deleted_at IS NULL)
    AND NOT EXISTS (SELECT 1 FROM sync_outbox o WHERE o.${SYNC_ANY_ZONE_SQL} AND o.sync_id = w.sync_id AND o.operation = 'DELETE')`;
