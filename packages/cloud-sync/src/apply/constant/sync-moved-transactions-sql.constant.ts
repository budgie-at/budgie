import { SYNC_ANY_ZONE_SQL } from './sync-any-zone-sql.constant';

export const SYNC_MOVED_TRANSACTIONS_SQL = `WITH stranded AS (
        SELECT o.id, m.id AS merge_id FROM transaction_entries e
        INNER JOIN transactions o ON o.id = COALESCE(e.original_transaction_id, e.transaction_id)
        INNER JOIN accounts a ON a.id IN (o.from_account_id, o.to_account_id)
        LEFT JOIN sync_record s ON s.sync_zone = o.sync_zone AND s.sync_id = o.sync_id
        LEFT JOIN transactions m ON m.id = e.transaction_id
            AND json_extract(s.payload, '$.encryptedFields.consolidationParentTransactionSyncId') IN (m.sync_id,
                (SELECT json_extract(payload, '$.encryptedFields.linkId') FROM sync_record WHERE sync_zone = m.sync_zone AND sync_id = m.sync_id))
        WHERE e.account_id = ?1 AND NOT EXISTS (SELECT 1 FROM transaction_entries k WHERE k.transaction_id = e.transaction_id
            AND k.original_transaction_id IS e.original_transaction_id AND +k.account_id = a.id)
    )
    SELECT t.id, r.payload, r.system_fields AS systemFields FROM transactions t
    INNER JOIN sync_record r ON r.sync_zone = t.sync_zone AND r.sync_id = t.sync_id AND r.payload IS NOT NULL
    WHERE (t.from_account_id = ?1 OR t.to_account_id = ?1
            OR t.id IN (SELECT id FROM stranded UNION SELECT merge_id FROM stranded))
        AND t.deleted_at IS NULL
        AND NOT (?3 AND COALESCE(t.consolidation_parent_transaction_id, t.consolidation_type) IS NOT NULL
            AND json_extract(r.payload, '$.encryptedFields.linkId') IS NOT NULL AND json_extract(r.payload, '$.encryptedFields.legCount') = 0)
        AND NOT EXISTS (SELECT 1 FROM sync_record f
            LEFT JOIN sync_pending p ON p.sync_zone = f.sync_zone AND p.sync_id = f.sync_id AND p.payload IS NOT f.payload
            WHERE f.${SYNC_ANY_ZONE_SQL} AND json_extract(f.payload, '$.encryptedFields.movedTo') IS NULL
                AND f.sync_id IN (r.sync_id, json_extract(r.payload, '$.encryptedFields.linkId'),
                    json_extract(r.payload, '$.encryptedFields.consolidationParentTransactionSyncId'))
                AND (p.id IS NOT NULL OR f.sync_zone IS NOT json_extract(r.payload, '$.encryptedFields.movedFrom')
                    AND instr(json_extract(f.payload, '$.encryptedFields.entries',
                        '$.encryptedFields.fromAccountSyncId', '$.encryptedFields.toAccountSyncId'), ?2) > 0))`;
