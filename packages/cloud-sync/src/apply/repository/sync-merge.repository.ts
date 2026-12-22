import { Db } from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isNotEmptyArray } from '@rnw-community/shared';

import type { SyncMergeSourceInterface } from '../interface/sync-merge-source.interface';

export class SyncMergeRepository extends Context.Service<SyncMergeRepository>()('@budgie/cloud-sync/SyncMergeRepository', {
    make: Effect.succeed({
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
