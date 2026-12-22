import { Db } from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { SYNC_WAITING_MERGES_SQL } from '../constant/sync-waiting-merges-sql.constant';

import type { SyncMergeStateInterface } from '../interface/sync-merge-state.interface';

const IN_IDS = 'IN (SELECT value FROM json_each(?))';
const IS_LIVE_MERGE = `SELECT 1 FROM transactions p WHERE p.id = s.consolidation_parent_transaction_id
    AND p.deleted_at IS NULL AND (p.consolidation_type IS NOT NULL OR p.type <> 'EXPENSE' OR s.type <> 'INCOME')`;
const RECORD_TYPE = `SELECT json_extract(r.payload, '$.encryptedFields.consolidationType') FROM sync_record r WHERE r.sync_zone = p.sync_zone AND r.sync_id = p.sync_id`;
const LOCAL_ENTRIES = `SELECT e.sync_id, e.type, e.amount, a.sync_id, CASE WHEN json_extract(r.payload, '$.encryptedFields.linkId') IS NULL THEN c.sync_id END
    FROM transaction_entries e INNER JOIN accounts a ON a.id = e.account_id LEFT JOIN categories c ON c.id = e.category_id
    WHERE e.transaction_id = t.id AND e.deleted_at IS NULL`;
const CLOUD_ENTRIES = `SELECT json_extract(copy.value, '$.syncId'), json_extract(copy.value, '$.type'), json_extract(copy.value, '$.amount'),
        json_extract(copy.value, '$.accountSyncId'),
        CASE WHEN json_extract(r.payload, '$.encryptedFields.linkId') IS NULL THEN json_extract(copy.value, '$.categorySyncId') END
    FROM sync_record home, json_each(COALESCE(json_extract(home.payload, '$.encryptedFields.entries'), '[]')) copy
    WHERE ((home.sync_zone = r.sync_zone AND home.sync_id = r.sync_id)
        OR (home.sync_zone IN ('personal', 'household') AND home.sync_id = json_extract(r.payload, '$.encryptedFields.linkId')))`;
const IS_KNOWN_HERE = `json_extract(copy.value, '$.deletedAt') IS NULL AND (json_extract(copy.value, '$.originalTransactionSyncId') IS NULL
    OR EXISTS (SELECT 1 FROM transactions o WHERE o.sync_id = json_extract(copy.value, '$.originalTransactionSyncId')
        AND (o.deleted_at IS NOT NULL OR o.consolidation_parent_transaction_id = t.id)))`;
const IS_QUEUED = 'EXISTS (SELECT 1 FROM sync_outbox o WHERE o.sync_zone = t.sync_zone AND o.sync_id = t.sync_id)';
const IS_QUEUED_DELETE =
    "EXISTS (SELECT 1 FROM sync_outbox o WHERE o.sync_zone = t.sync_zone AND o.sync_id = t.sync_id AND o.operation = 'DELETE')";

export class SyncEntryHomeRepository extends Context.Service<SyncEntryHomeRepository>()('@budgie/cloud-sync/SyncEntryHomeRepository', {
    make: Effect.sync(() => {
        const write = (tableName: string, type: 'update' | 'delete', sql: string, ids: readonly number[]) =>
            Db.mutation(
                { type, tables: [tableName] },
                Db.query(db => db.$client.unsafe<{ readonly id: number }>(sql, [JSON.stringify(ids)]))
            );

        return {
            expand: (ids: readonly number[]) =>
                Db.unsafeRead<{ readonly id: number }>(
                    `WITH touched AS (SELECT value AS id FROM json_each(?))
                    SELECT id FROM touched
                    UNION SELECT t.id FROM transactions t INNER JOIN touched ON t.consolidation_parent_transaction_id = touched.id
                    UNION SELECT e.original_transaction_id FROM transaction_entries e INNER JOIN touched ON e.transaction_id = touched.id
                        WHERE e.original_transaction_id IS NOT NULL`,
                    [JSON.stringify(ids)]
                ).pipe(Effect.map(rows => rows.map(({ id }) => id))),
            findAccountIds: (ids: readonly number[]) =>
                Db.unsafeRead<{ readonly accountId: number }>(
                    `SELECT account_id AS accountId FROM transaction_entries WHERE transaction_id ${IN_IDS}
                    UNION SELECT account_id FROM transaction_entries WHERE original_transaction_id ${IN_IDS}`,
                    [JSON.stringify(ids), JSON.stringify(ids)]
                ).pipe(Effect.map(rows => rows.map(({ accountId }) => accountId))),
            clearTypes: (ids: readonly number[]) =>
                write('transactions', 'update', `UPDATE transactions SET consolidation_type = NULL WHERE id ${IN_IDS}`, ids),
            restoreTypes: (ids: readonly number[]) =>
                write(
                    'transactions',
                    'update',
                    `UPDATE transactions AS p SET consolidation_type = (${RECORD_TYPE})
                    WHERE p.id IN (SELECT s.consolidation_parent_transaction_id FROM transactions s WHERE s.id ${IN_IDS} AND s.deleted_at IS NULL)
                        AND p.consolidation_type IS NULL AND (${RECORD_TYPE}) IS NOT NULL`,
                    ids
                ),
            clearDanglingParents: (ids: readonly number[]) =>
                write(
                    'transactions',
                    'update',
                    `UPDATE transactions AS s SET consolidation_parent_transaction_id = NULL
                    WHERE s.id ${IN_IDS} AND s.consolidation_parent_transaction_id IS NOT NULL
                        AND (s.deleted_at IS NOT NULL OR NOT EXISTS (${IS_LIVE_MERGE})) RETURNING id`,
                    ids
                ),
            moveHome: (ids: readonly number[]) =>
                write(
                    'transaction_entries',
                    'update',
                    `UPDATE transaction_entries SET
                        transaction_id = COALESCE((SELECT s.consolidation_parent_transaction_id FROM transactions s WHERE s.id = original_transaction_id), original_transaction_id),
                        original_transaction_id = CASE WHEN (SELECT s.consolidation_parent_transaction_id FROM transactions s WHERE s.id = original_transaction_id) IS NULL
                            THEN NULL ELSE original_transaction_id END
                    WHERE original_transaction_id ${IN_IDS}
                        AND transaction_id IS NOT (SELECT s.consolidation_parent_transaction_id FROM transactions s WHERE s.id = original_transaction_id)`,
                    ids
                ).pipe(
                    Effect.andThen(
                        write(
                            'transaction_entries',
                            'update',
                            `UPDATE transaction_entries SET original_transaction_id = transaction_id,
                                transaction_id = (SELECT s.consolidation_parent_transaction_id FROM transactions s WHERE s.id = transaction_id)
                            WHERE transaction_id ${IN_IDS} AND original_transaction_id IS NULL AND deleted_at IS NULL
                                AND (SELECT s.consolidation_parent_transaction_id FROM transactions s WHERE s.id = transaction_id) IS NOT NULL`,
                            ids
                        )
                    )
                ),
            deleteCopiesOf: (sourceId: number) =>
                write('transaction_entries', 'delete', `DELETE FROM transaction_entries WHERE original_transaction_id ${IN_IDS}`, [
                    sourceId
                ]),
            findStaleHomes: (ids: readonly number[]) =>
                Db.unsafeRead<Pick<SyncMergeStateInterface, 'syncZone' | 'syncId'>>(
                    `SELECT t.sync_zone AS syncZone, t.sync_id AS syncId FROM transactions t
                    LEFT JOIN sync_record r ON r.sync_zone = t.sync_zone AND r.sync_id = t.sync_id AND r.record_type = 'Transaction'
                    WHERE t.id ${IN_IDS} AND t.deleted_at IS NULL AND NOT ${IS_QUEUED_DELETE} AND (r.sync_id IS NOT NULL OR ${IS_QUEUED})
                        AND CASE WHEN t.consolidation_parent_transaction_id IS NULL
                            AND json_extract(r.payload, '$.encryptedFields.consolidationParentTransactionSyncId') IS NOT NULL
                        THEN json_extract(r.payload, '$.encryptedFields.consolidationParentTransactionSyncId') NOT IN (${SYNC_WAITING_MERGES_SQL})
                        ELSE EXISTS (${LOCAL_ENTRIES} EXCEPT ${CLOUD_ENTRIES}) OR EXISTS (${CLOUD_ENTRIES} AND ${IS_KNOWN_HERE} EXCEPT ${LOCAL_ENTRIES}) END`,
                    [JSON.stringify(ids)]
                )
        };
    })
}) {
    static readonly layer = Layer.effect(SyncEntryHomeRepository, SyncEntryHomeRepository.make);
}
