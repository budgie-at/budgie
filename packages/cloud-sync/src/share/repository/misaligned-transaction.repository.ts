import { Db, HOUSEHOLD_SYNC_ZONE, PERSONAL_SYNC_ZONE } from '@budgie/contracts';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { isNotEmptyArray } from '@rnw-community/shared';

const hasRowsOutsidePersonalZone = Db.unsafeRead(
    `SELECT 1 AS isFound WHERE ${['accounts', 'transactions', 'transaction_entries', 'transaction_rejected_groups']
        .map(tableName => `(SELECT MIN(sync_zone) FROM ${tableName}) < ?1 OR (SELECT MAX(sync_zone) FROM ${tableName}) > ?1`)
        .join(' OR ')}`,
    [PERSONAL_SYNC_ZONE]
).pipe(Effect.map(isNotEmptyArray));

export const findMisalignedTransactionIds = Db.unsafeRead<{ readonly id: number }>(
    `SELECT u.id FROM (SELECT DISTINCT e.transaction_id AS id
            FROM accounts a INNER JOIN transaction_entries e ON e.account_id = a.id LEFT JOIN categories c ON c.id = e.category_id
            WHERE a.sync_zone <> ? AND (e.sync_zone <> a.sync_zone OR (c.id IS NOT NULL AND c.sync_zone <> a.sync_zone))
            UNION
            SELECT DISTINCT t.id
            FROM transaction_entries e INNER JOIN accounts a ON a.id = e.account_id
            INNER JOIN transactions t ON t.id IN (e.transaction_id, e.original_transaction_id)
            WHERE a.sync_zone <> t.sync_zone AND (a.sync_zone = ? OR NOT EXISTS (
                SELECT 1 FROM transaction_entries o INNER JOIN accounts b ON b.id = o.account_id
                    WHERE (o.transaction_id = t.id OR o.original_transaction_id = t.id) AND b.sync_zone = t.sync_zone))
                AND NOT EXISTS (SELECT 1 FROM transactions o WHERE o.sync_zone = a.sync_zone AND o.sync_id = t.sync_id)
            UNION
            SELECT DISTINCT e.transaction_id
            FROM transaction_entries e INNER JOIN accounts a ON a.id = e.account_id
            WHERE e.sync_zone = ? AND a.sync_zone = ?
            UNION
            SELECT DISTINCT t.id
            FROM transactions t INNER JOIN transaction_tags tt ON tt.transaction_id = t.id INNER JOIN tags g ON g.id = tt.tag_id
            WHERE t.sync_zone <> ? AND g.sync_zone <> t.sync_zone
            UNION
            SELECT DISTINCT rejected_group.transaction_id
            FROM transaction_rejected_groups rejected_group INNER JOIN transactions t ON t.id = rejected_group.transaction_id
            WHERE rejected_group.sync_zone <> t.sync_zone) u INNER JOIN transactions t ON t.id = u.id
            WHERE NOT EXISTS (SELECT 1 FROM sync_pending p WHERE p.missing_sync_id = t.sync_id AND p.record_type = 'TransactionLeg')`,
    [PERSONAL_SYNC_ZONE, PERSONAL_SYNC_ZONE, HOUSEHOLD_SYNC_ZONE, PERSONAL_SYNC_ZONE, PERSONAL_SYNC_ZONE]
).pipe(
    Effect.when(hasRowsOutsidePersonalZone),
    Effect.map(rows => Option.getOrElse(rows, () => []).map(({ id }) => id))
);
