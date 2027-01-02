import { Db, HOUSEHOLD_SYNC_ZONE, PERSONAL_SYNC_ZONE, SYNC_DELETED_RECORD_TYPE } from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isNotEmptyArray } from '@rnw-community/shared';

import { SYNC_ANY_ZONE_SQL } from '../constant/sync-any-zone-sql.constant';
import { SYNC_AWAITED_MISSING_RECORD_TYPE } from '../constant/sync-awaited.constant';
import { SYNC_MOVED_TRANSACTIONS_SQL } from '../constant/sync-moved-transactions-sql.constant';
import { SYNC_WAITING_MERGES_SQL } from '../constant/sync-waiting-merges-sql.constant';
import { buildGoneRecordSql } from '../utils/build-gone-record-sql.util';

import type { SyncLocalRowInterface } from '../interface/sync-local-row.interface';
import type { SyncMergeSourceInterface } from '../interface/sync-merge-source.interface';
import type { SyncMergeStateInterface } from '../interface/sync-merge-state.interface';
import type { SyncMovedTransactionInterface } from '../interface/sync-moved-transaction.interface';

const IN_IDS = 'IN (SELECT value FROM json_each(?))';
const ONLY_ACCOUNT = `SELECT CASE WHEN COUNT(DISTINCT e.account_id) = 1 THEN MIN(e.account_id) END FROM transaction_entries e
    WHERE (e.original_transaction_id = t.id OR (e.transaction_id = t.id AND e.original_transaction_id IS NULL)) AND e.deleted_at IS NULL`;
const IS_QUEUED = 'EXISTS (SELECT 1 FROM sync_outbox o WHERE o.sync_zone = t.sync_zone AND o.sync_id = t.sync_id)';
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
        OR (home.${SYNC_ANY_ZONE_SQL} AND home.sync_id = json_extract(r.payload, '$.encryptedFields.linkId')))`;
const IS_KNOWN_HERE = `json_extract(copy.value, '$.deletedAt') IS NULL AND (json_extract(copy.value, '$.originalTransactionSyncId') IS NULL
    OR EXISTS (SELECT 1 FROM transactions o WHERE o.sync_id = json_extract(copy.value, '$.originalTransactionSyncId')
        AND (o.deleted_at IS NOT NULL OR o.consolidation_parent_transaction_id = t.id)))`;

export class SyncMergeRepository extends Context.Service<SyncMergeRepository>()('@budgie/cloud-sync/SyncMergeRepository', {
    make: Effect.sync(() => {
        const write = (tableName: string, type: 'update' | 'delete', sql: string, ids: readonly number[]) =>
            Db.mutation(
                { type, tables: [tableName] },
                Db.query(db => db.$client.unsafe<{ readonly id: number }>(sql, [JSON.stringify(ids)]))
            );

        const updateEntries = (sql: string, ids: readonly number[]) => write('transaction_entries', 'update', sql, ids);

        return {
            canMoveSharedEntry: (previousId: number, accountId: number) =>
                Db.unsafeRead<{ readonly id: number }>(
                    `SELECT a.id FROM accounts a INNER JOIN accounts previous ON previous.id = ? AND previous.instrument_id = a.instrument_id
                        WHERE a.id = ? AND a.sync_zone = ? AND a.deleted_at IS NULL AND a.is_active = 1 AND a.is_external = 0`,
                    [previousId, accountId, HOUSEHOLD_SYNC_ZONE]
                ).pipe(Effect.map(isNotEmptyArray)),
            hasSameInstrument: (accountLocalIds: readonly number[]) =>
                Db.unsafeRead<{ readonly total: number }>(
                    `SELECT COUNT(DISTINCT instrument_id) AS total FROM accounts WHERE id ${IN_IDS}`,
                    [JSON.stringify(accountLocalIds)]
                ).pipe(Effect.map(([{ total }]) => total < 2)),
            findStates: (ids: readonly number[]) =>
                Db.unsafeRead<SyncMergeStateInterface>(
                    `SELECT t.id, t.sync_id AS syncId, t.sync_zone AS syncZone, t.consolidation_parent_transaction_id AS parentId,
                        t.consolidation_type AS consolidationType, t.external_id AS externalId, t.external_source AS externalSource,
                        t.deleted_at AS deletedAt,
                        (SELECT COUNT(*) FROM transactions s WHERE s.consolidation_parent_transaction_id = t.id AND s.deleted_at IS NULL) AS sourceCount
                    FROM json_each(?) ids INNER JOIN transactions t ON t.id = ids.value ORDER BY ids.key`,
                    [JSON.stringify(ids)]
                ),
            findTransactionsOfAccount: (accountLocalId: number) =>
                Db.unsafeRead<{ readonly id: number; readonly isMerge: number }>(
                    `SELECT id, consolidation_type IS NOT NULL AS isMerge FROM transactions WHERE deleted_at IS NULL
                        AND (from_account_id = ?1 OR to_account_id = ?1
                            OR id IN (SELECT transaction_id FROM transaction_entries WHERE account_id = ?1))`,
                    [accountLocalId]
                ),
            findMovedFromAccount: (accountLocalId: number, accountSyncId: string, isLeaving: boolean) =>
                Db.unsafeRead<SyncMovedTransactionInterface>(SYNC_MOVED_TRANSACTIONS_SQL, [
                    accountLocalId,
                    accountSyncId,
                    Number(isLeaving)
                ]),
            holdUntilReturned: (tableName: string, missingSyncId: string, ids: readonly number[]) =>
                Db.mutation(
                    { type: 'insert', tables: ['sync_pending'] },
                    Db.query(db =>
                        db.$client.unsafe(
                            `INSERT OR IGNORE INTO sync_pending
                                (sync_zone, sync_id, record_type, missing_record_type, missing_sync_id, system_fields, payload)
                            SELECT r.sync_zone, r.sync_id, r.record_type, ?1, ?2, r.system_fields, r.payload
                            FROM transactions t INNER JOIN sync_record r ON r.sync_zone = t.sync_zone AND r.sync_id = t.sync_id
                            WHERE t.id IN (SELECT value FROM json_each(?3)) AND t.sync_zone = '${PERSONAL_SYNC_ZONE}' AND r.payload IS NOT NULL
                                AND (t.consolidation_type IS NULL OR json_extract(r.payload, '$.encryptedFields.consolidationType') IS NOT NULL)
                                AND (t.consolidation_parent_transaction_id IS NULL OR instr(r.payload, ?2) > 0
                                    OR json_extract(r.payload, '$.encryptedFields.consolidationParentTransactionSyncId') IS NOT NULL)`,
                            [tableName, missingSyncId, JSON.stringify(ids)]
                        )
                    )
                ),
            findCounterpartAccountIds: (accountLocalId: number) =>
                Db.unsafeRead<{ readonly accountId: number }>(
                    `SELECT DISTINCT e.account_id AS accountId FROM transactions t INNER JOIN transaction_entries e ON e.transaction_id = t.id
                    WHERE (t.from_account_id = ?1 OR t.to_account_id = ?1) AND e.account_id <> ?1
                    UNION SELECT d.debt_account_id FROM debt_events d WHERE d.debt_account_id <> ?1
                        AND (d.transaction_id IN (SELECT id FROM transactions WHERE from_account_id = ?1 OR to_account_id = ?1)
                            OR d.transaction_entry_id IN (SELECT id FROM transaction_entries WHERE account_id = ?1))`,
                    [accountLocalId]
                ).pipe(Effect.map(rows => rows.map(({ accountId }) => accountId))),
            clearReference: (tableName: string, column: string, localId: number) =>
                write(tableName, 'update', `UPDATE ${tableName} SET ${column} = NULL WHERE ${column} ${IN_IDS}`, [localId]),
            deleteBalance: (accountLocalId: number) =>
                write('account_balances', 'delete', `DELETE FROM account_balances WHERE account_id ${IN_IDS}`, [accountLocalId]),
            findSourceIds: (mergeIds: readonly number[]) =>
                Db.unsafeRead<{ readonly id: number; readonly isEdited: number }>(
                    `SELECT t.id, EXISTS (SELECT 1 FROM sync_outbox o WHERE o.sync_zone = t.sync_zone AND o.sync_id = t.sync_id
                        AND o.changed_columns LIKE '%"transaction_entries"%') AS isEdited
                    FROM transactions t WHERE t.consolidation_parent_transaction_id ${IN_IDS}`,
                    [JSON.stringify(mergeIds)]
                ),
            findOwnedEntries: (transactionLocalId: number) =>
                Db.unsafeRead<SyncLocalRowInterface>(
                    `SELECT rowid AS localRowId, * FROM transaction_entries WHERE transaction_id = ? AND original_transaction_id IS NULL
                    UNION ALL SELECT rowid AS localRowId, * FROM transaction_entries WHERE original_transaction_id = ?`,
                    [transactionLocalId, transactionLocalId]
                ),
            withOuterMerges: (ids: readonly number[], generatedIds: readonly number[] = []) =>
                Db.unsafeRead<{ readonly id: number; readonly isAroundGenerated: number }>(
                    `WITH RECURSIVE family(id, depth, isAroundGenerated) AS (
                        SELECT value, 0, value IN (SELECT value FROM json_each(?)) FROM json_each(?)
                        UNION SELECT t.consolidation_parent_transaction_id, depth + 1, isAroundGenerated
                        FROM family INNER JOIN transactions t ON t.id = family.id
                        WHERE t.consolidation_parent_transaction_id IS NOT NULL AND depth < 20)
                    SELECT id, MAX(isAroundGenerated) AS isAroundGenerated FROM family GROUP BY id ORDER BY MAX(depth) DESC`,
                    [JSON.stringify(generatedIds), JSON.stringify(ids)]
                ),
            findWaitingFor: (names: readonly string[]) =>
                Db.unsafeRead<{ readonly syncId: string }>(
                    `SELECT sync_id AS syncId FROM sync_pending WHERE missing_record_type IN ('transactions', '${SYNC_AWAITED_MISSING_RECORD_TYPE}')
                        AND missing_sync_id ${IN_IDS}`,
                    [JSON.stringify(names)]
                ).pipe(Effect.map(rows => rows.map(({ syncId }) => syncId))),
            forgetChanges: (columns: readonly string[], transactions: readonly { readonly id: number }[]) =>
                Db.mutation(
                    { type: 'update', tables: ['sync_outbox'] },
                    Db.query(db =>
                        db.$client.unsafe(
                            `UPDATE sync_outbox SET changed_columns = (SELECT json_group_array(value) FROM json_each(changed_columns) WHERE value NOT IN (
                                SELECT value FROM json_each(?))) WHERE (sync_zone, sync_id) IN (SELECT sync_zone, sync_id FROM transactions WHERE id ${IN_IDS})`,
                            [JSON.stringify(columns), JSON.stringify(transactions.map(({ id }) => id))]
                        )
                    )
                ),
            queueEntries: (transactionLocalId: number) =>
                write(
                    'sync_outbox',
                    'update',
                    `INSERT INTO sync_outbox (record_type, sync_zone, sync_id, operation, changed_columns)
                    SELECT 'Transaction', sync_zone, sync_id, 'SAVE', '["transaction_entries"]' FROM transactions WHERE id ${IN_IDS}
                    ON CONFLICT (sync_zone, sync_id) DO UPDATE SET changed_columns = json_insert(changed_columns, '$[#]', 'transaction_entries'),
                        sync_revision = sync_revision + 1
                    WHERE operation = 'SAVE' AND changed_columns NOT LIKE '%"transaction_entries"%'`,
                    [transactionLocalId]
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
                        COALESCE(o.changed_columns LIKE '%_account_id"%', 0) AS isAccountPending,
                        json_extract(r.payload, '$.encryptedFields.consolidationParentTransactionSyncId') AS recordParent
                    FROM transactions t
                    LEFT JOIN sync_outbox o ON o.sync_zone = t.sync_zone AND o.sync_id = t.sync_id
                    LEFT JOIN sync_record r ON r.sync_zone = t.sync_zone AND r.sync_id = t.sync_id
                    WHERE t.id = ?`,
                    [JSON.stringify(claimedIds), transactionLocalId]
                ).pipe(Effect.map(rows => rows.at(0) ?? null)),
            isDeletionPending: (syncId: string) =>
                Db.unsafeRead<{ readonly found: number }>(
                    `SELECT 1 AS found FROM sync_outbox WHERE ${SYNC_ANY_ZONE_SQL} AND sync_id = ? AND operation = 'DELETE' LIMIT 1`,
                    [syncId]
                ).pipe(Effect.map(isNotEmptyArray)),
            isDeletedHere: (syncId: string, namedBy: { readonly zone: string; readonly recordName: string }) =>
                Db.unsafeRead<{ readonly found: number }>(
                    `SELECT 1 AS found WHERE NOT EXISTS (SELECT 1 FROM sync_pending WHERE ${SYNC_ANY_ZONE_SQL} AND sync_id = ?1) AND (
                        EXISTS (SELECT 1 FROM sync_outbox WHERE sync_zone = ?2 AND sync_id = ?1 AND operation = 'DELETE')
                        OR EXISTS (SELECT 1 FROM sync_record WHERE sync_zone = ?2 AND sync_id = ?1
                            AND record_type = '${SYNC_DELETED_RECORD_TYPE}')
                        OR EXISTS (SELECT 1 FROM sync_record WHERE sync_zone = ?2 AND sync_id = ?3 AND instr(payload, '"' || ?1 || '"') > 0)
                            AND NOT EXISTS (SELECT 1 FROM sync_record WHERE sync_zone <> ?2 AND sync_id = ?1
                                AND record_type = '${SYNC_DELETED_RECORD_TYPE}'))`,
                    [syncId, namedBy.zone, namedBy.recordName]
                ).pipe(Effect.map(isNotEmptyArray)),
            isDeletedInCloud: (syncId: string, zone: string) =>
                Db.unsafeRead<{ readonly found: number }>(`SELECT 1 AS found WHERE ${buildGoneRecordSql('?1', '?2')}`, [zone, syncId]).pipe(
                    Effect.map(isNotEmptyArray)
                ),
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
                    UNION SELECT account_id FROM transaction_entries WHERE original_transaction_id ${IN_IDS}
                    UNION SELECT debt_account_id FROM debt_events WHERE transaction_id ${IN_IDS}`,
                    [JSON.stringify(ids), JSON.stringify(ids), JSON.stringify(ids)]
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
            alignAccounts: (transactionLocalId: number) =>
                write(
                    'transactions',
                    'update',
                    `UPDATE transactions AS t SET
                        from_account_id = CASE WHEN from_account_id IS NOT NULL THEN COALESCE((${ONLY_ACCOUNT} AND e.type = 'CREDIT'), from_account_id) END,
                        to_account_id = CASE WHEN to_account_id IS NOT NULL THEN COALESCE((${ONLY_ACCOUNT} AND e.type = 'DEBIT'), to_account_id) END
                    WHERE t.id ${IN_IDS} AND t.consolidation_parent_transaction_id IS NULL`,
                    [transactionLocalId]
                ),
            releaseEditedCopies: (parentId: number) =>
                updateEntries(
                    `UPDATE transaction_entries SET transaction_id = original_transaction_id, original_transaction_id = NULL
                        WHERE transaction_id ${IN_IDS} AND original_transaction_id IN (
                            SELECT t.id FROM transactions t INNER JOIN sync_outbox o ON t.sync_zone = o.sync_zone AND t.sync_id = o.sync_id
                            WHERE t.consolidation_parent_transaction_id = transaction_entries.transaction_id
                                AND o.operation = 'SAVE' AND o.changed_columns LIKE '%"transaction_entries"%')`,
                    [parentId]
                ),
            moveHome: (ids: readonly number[]) =>
                updateEntries(
                    `UPDATE transaction_entries AS e SET transaction_id = home.id, original_transaction_id = NULLIF(source.id, home.id)
                    FROM json_each(?) touched INNER JOIN transactions source ON source.id = touched.value
                        INNER JOIN transactions home ON home.id = COALESCE(source.consolidation_parent_transaction_id, source.id)
                    WHERE (e.original_transaction_id = source.id
                            OR (e.transaction_id = source.id AND e.original_transaction_id IS NULL AND e.deleted_at IS NULL))
                        AND e.transaction_id <> home.id`,
                    ids
                ),
            deleteCopiesOf: (sourceId: number) =>
                write('transaction_entries', 'delete', `DELETE FROM transaction_entries WHERE original_transaction_id ${IN_IDS}`, [
                    sourceId
                ]),
            findHomesNaming: (ids: readonly number[], sourceNames: readonly string[]) =>
                Db.unsafeRead<Pick<SyncMergeStateInterface, 'syncZone' | 'syncId'>>(
                    `SELECT t.sync_zone AS syncZone, t.sync_id AS syncId FROM transactions t
                    INNER JOIN sync_record r ON r.sync_zone = t.sync_zone AND r.sync_id = t.sync_id
                    WHERE t.id ${IN_IDS} AND t.deleted_at IS NULL AND EXISTS (
                        SELECT 1 FROM json_each(COALESCE(json_extract(r.payload, '$.encryptedFields.entries'), '[]')) copy
                        WHERE json_extract(copy.value, '$.originalTransactionSyncId') ${IN_IDS})`,
                    [JSON.stringify(ids), JSON.stringify(sourceNames)]
                ),
            findStaleHomes: (ids: readonly number[]) =>
                Db.unsafeRead<Pick<SyncMergeStateInterface, 'syncZone' | 'syncId'>>(
                    `SELECT t.sync_zone AS syncZone, t.sync_id AS syncId FROM transactions t
                    LEFT JOIN sync_record r ON r.sync_zone = t.sync_zone AND r.sync_id = t.sync_id AND r.record_type = 'Transaction'
                    WHERE t.id ${IN_IDS} AND t.deleted_at IS NULL AND (r.sync_id IS NOT NULL OR ${IS_QUEUED})
                        AND CASE WHEN t.consolidation_parent_transaction_id IS NULL
                            AND json_extract(r.payload, '$.encryptedFields.consolidationParentTransactionSyncId') IS NOT NULL
                        THEN json_extract(r.payload, '$.encryptedFields.consolidationParentTransactionSyncId') NOT IN (${SYNC_WAITING_MERGES_SQL})
                        ELSE EXISTS (${LOCAL_ENTRIES} EXCEPT ${CLOUD_ENTRIES}) OR EXISTS (${CLOUD_ENTRIES} AND ${IS_KNOWN_HERE} EXCEPT ${LOCAL_ENTRIES}) END`,
                    [JSON.stringify(ids)]
                )
        };
    })
}) {
    static readonly layer = Layer.effect(SyncMergeRepository, SyncMergeRepository.make);
}
