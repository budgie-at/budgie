import { Db } from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isNotEmptyArray } from '@rnw-community/shared';

import type { SyncLocalRowInterface } from '../interface/sync-local-row.interface';
import type { SyncMergeSourceInterface } from '../interface/sync-merge-source.interface';
import type { SyncMergeStateInterface } from '../interface/sync-merge-state.interface';

const IN_IDS = 'IN (SELECT value FROM json_each(?))';
const IS_QUEUED = 'EXISTS (SELECT 1 FROM sync_outbox o WHERE o.sync_zone = t.sync_zone AND o.sync_id = t.sync_id)';

export class SyncMergeRepository extends Context.Service<SyncMergeRepository>()('@budgie/cloud-sync/SyncMergeRepository', {
    make: Effect.succeed({
        findStates: (ids: readonly number[]) =>
            Db.unsafeRead<SyncMergeStateInterface>(
                `SELECT t.id, t.sync_id AS syncId, t.sync_zone AS syncZone, t.consolidation_parent_transaction_id AS parentId,
                    t.consolidation_type AS consolidationType, t.external_id AS externalId, t.external_source AS externalSource,
                    t.deleted_at AS deletedAt,
                    (SELECT COUNT(*) FROM transactions s WHERE s.consolidation_parent_transaction_id = t.id AND s.deleted_at IS NULL) AS sourceCount,
                    COALESCE(r.payload IS NOT NULL AND json_extract(r.payload, '$.encryptedFields.consolidationType') IS NULL, 0)
                        AND NOT ${IS_QUEUED} AS isRecordUnmerged
                FROM transactions t LEFT JOIN sync_record r ON r.sync_zone = t.sync_zone AND r.sync_id = t.sync_id
                WHERE t.id ${IN_IDS}`,
                [JSON.stringify(ids)]
            ),
        findSourceIds: (mergeIds: readonly number[]) =>
            Db.unsafeRead<{ readonly id: number; readonly isEdited: number }>(
                `SELECT t.id, EXISTS (SELECT 1 FROM sync_outbox o WHERE o.sync_zone = t.sync_zone AND o.sync_id = t.sync_id
                    AND o.changed_columns LIKE '%"transaction_entries"%') AS isEdited
                FROM transactions t WHERE t.consolidation_parent_transaction_id ${IN_IDS}`,
                [JSON.stringify(mergeIds)]
            ),
        hasSources: (mergeLocalId: number) =>
            Db.unsafeRead<{ readonly found: number }>(
                `SELECT 1 AS found FROM transactions WHERE consolidation_parent_transaction_id = ? AND deleted_at IS NULL LIMIT 1`,
                [mergeLocalId]
            ).pipe(Effect.map(isNotEmptyArray)),
        findOwnedEntries: (transactionLocalId: number) =>
            Db.unsafeRead<SyncLocalRowInterface>(
                `SELECT rowid AS localRowId, * FROM transaction_entries WHERE transaction_id = ? AND original_transaction_id IS NULL
                UNION ALL SELECT rowid AS localRowId, * FROM transaction_entries WHERE original_transaction_id = ?`,
                [transactionLocalId, transactionLocalId]
            ),
        withOuterMerges: (ids: readonly number[]) =>
            Db.unsafeRead<{ readonly id: number }>(
                `WITH RECURSIVE family(id, depth) AS (SELECT value, 0 FROM json_each(?)
                    UNION SELECT t.consolidation_parent_transaction_id, depth + 1 FROM family INNER JOIN transactions t ON t.id = family.id
                    WHERE t.consolidation_parent_transaction_id IS NOT NULL AND depth < 20)
                SELECT id FROM family GROUP BY id ORDER BY MAX(depth) DESC`,
                [JSON.stringify(ids)]
            ).pipe(Effect.map(rows => rows.map(({ id }) => id))),
        findWaitingFor: (names: readonly string[]) =>
            Db.unsafeRead<{ readonly syncId: string }>(
                `SELECT sync_id AS syncId FROM sync_pending WHERE missing_record_type = 'transactions'
                    AND missing_sync_id ${IN_IDS}`,
                [JSON.stringify(names)]
            ).pipe(Effect.map(rows => rows.map(({ syncId }) => syncId))),
        forgetChange: (
            column: 'consolidation_parent_transaction_id' | 'transaction_entries',
            transactions: readonly { readonly id: number }[]
        ) =>
            Db.mutation(
                { type: 'update', tables: ['sync_outbox'] },
                Db.query(db =>
                    db.$client.unsafe(
                        `UPDATE sync_outbox SET changed_columns = (SELECT json_group_array(value) FROM json_each(changed_columns)
                            WHERE value <> ?)
                        WHERE (sync_zone, sync_id) IN (SELECT t.sync_zone, t.sync_id FROM transactions t WHERE t.id ${IN_IDS})`,
                        [column, JSON.stringify(transactions.map(({ id }) => id))]
                    )
                )
            ),
        findSource: (transactionLocalId: number, claimedIds: readonly number[]) =>
            Db.unsafeRead<SyncMergeSourceInterface>(
                `SELECT t.sync_id AS syncId, t.consolidation_parent_transaction_id AS parentId,
                    t.deleted_at IS NOT NULL OR COALESCE(o.operation = 'DELETE', 0) AS isGone,
                    t.consolidation_parent_transaction_id IS NULL
                        AND COALESCE(o.changed_columns LIKE '%"consolidation_parent_transaction_id"%', 0)
                        AND (json_extract(r.payload, '$.encryptedFields.consolidationParentTransactionSyncId') IS NOT NULL
                            OR (t.refund_auto_pair_disabled = 1
                                AND COALESCE(json_extract(r.payload, '$.encryptedFields.refundAutoPairDisabled'), 0) = 0)
                            OR EXISTS (SELECT 1 FROM transaction_rejected_groups g
                                WHERE g.transaction_id = t.id AND json_array_length(g.member_sync_ids) > 1 AND NOT EXISTS (
                                    SELECT 1 FROM json_each(g.member_sync_ids) member WHERE member.value NOT IN (
                                        SELECT claimed.sync_id FROM transactions claimed
                                        INNER JOIN json_each(?) c ON c.value IN (claimed.id, claimed.consolidation_parent_transaction_id))))) AS isUndone,
                    COALESCE(o.changed_columns LIKE '%"transaction_entries"%', 0) AS isEntriesPending,
                    json_extract(r.payload, '$.encryptedFields.consolidationParentTransactionSyncId') AS recordParent
                FROM transactions t
                LEFT JOIN sync_outbox o ON o.sync_zone = t.sync_zone AND o.sync_id = t.sync_id
                LEFT JOIN sync_record r ON r.sync_zone = t.sync_zone AND r.sync_id = t.sync_id
                WHERE t.id = ?`,
                [JSON.stringify(claimedIds), transactionLocalId]
            ).pipe(Effect.map(rows => rows.at(0) ?? null)),
        isDeletionPending: (syncId: string) =>
            Db.unsafeRead<{ readonly found: number }>(
                `SELECT 1 AS found FROM sync_outbox WHERE sync_id = ? AND operation = 'DELETE' LIMIT 1`,
                [syncId]
            ).pipe(Effect.map(isNotEmptyArray))
    })
}) {
    static readonly layer = Layer.effect(SyncMergeRepository, SyncMergeRepository.make);
}
