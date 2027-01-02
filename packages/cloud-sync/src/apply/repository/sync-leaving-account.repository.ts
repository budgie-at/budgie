import {
    Db,
    HOUSEHOLD_SYNC_ZONE,
    MOVED_ENTRIES_SYNC_ZONE,
    PERSONAL_SYNC_ZONE,
    SYNC_DELETED_RECORD_TYPE,
    SyncRecordTypeEnum,
    TransactionEntryTypeEnum,
    TransactionTypeEnum
} from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isEmptyArray, isNotEmptyArray } from '@rnw-community/shared';

import { deriveTransactionLinkId } from '../../mapping/utils/derive-transaction-link-id.util';
import { SYNC_ANY_ZONE_SQL } from '../constant/sync-any-zone-sql.constant';
import { buildGoneRecordSql } from '../utils/build-gone-record-sql.util';
import { stringifySyncJson } from '../utils/stringify-sync-json.util';

import type { HouseholdLabeledRowInterface } from '../../share/interface/household-labeled-row.interface';

const EDITED_MERGES = `FROM transactions s INNER JOIN transactions m ON m.id = s.consolidation_parent_transaction_id
    AND m.consolidation_type IS NOT NULL AND m.deleted_at IS NULL AND s.deleted_at IS NULL
    AND m.sync_zone = '${PERSONAL_SYNC_ZONE}' AND s.sync_zone = m.sync_zone
    INNER JOIN sync_outbox o ON o.sync_zone = s.sync_zone AND o.sync_id IN (s.sync_id, m.sync_id)
    AND o.operation = 'SAVE' AND o.changed_columns LIKE '%"transaction_entries"%'`;
const IS_REFUND_COPY = `m.consolidation_type = 'REFUND' AND m.from_account_id <> old.id
    AND json_extract(home.payload, '$.encryptedFields.consolidationType') = 'REFUND'
    AND EXISTS (SELECT 1 FROM json_each(json_extract(home.payload, '$.encryptedFields.entries')) copy
        WHERE json_extract(copy.value, '$.originalTransactionSyncId') = s.sync_id
            AND json_extract(copy.value, '$.accountSyncId') = old.sync_id AND json_extract(copy.value, '$.deletedAt') IS NULL)`;

const namesAccount = (alias: string) => `(COALESCE(${alias}.from_account_id, 0) = ?1 OR COALESCE(${alias}.to_account_id, 0) = ?1)`;
const isEntryOf = (entry: string, alias: string) =>
    `${entry}.deleted_at IS NULL AND ${alias}.id = COALESCE(${entry}.original_transaction_id, ${entry}.transaction_id)`;

const hasTwinEntry = (condition: string) =>
    `EXISTS (SELECT 1 FROM family mine INNER JOIN family other ON other.rootId = mine.rootId AND other.id <> mine.id
        INNER JOIN transactions twin ON twin.id = other.id AND twin.deleted_at IS NULL
        INNER JOIN transaction_entries copy ON ${isEntryOf('copy', 'twin')} AND copy.account_id = own.account_id
        WHERE mine.id = t.id AND (twin.sync_id < t.sync_id OR NOT ${namesAccount('twin')}) AND ${condition})`;

export class SyncLeavingAccountRepository extends Context.Service<SyncLeavingAccountRepository>()(
    '@budgie/cloud-sync/SyncLeavingAccountRepository',
    {
        make: Effect.sync(() => {
            const write = <Row extends object>(tableName: string, type: 'update' | 'delete', sql: string, params: (string | number)[]) =>
                Db.mutation(
                    { type, tables: [tableName] },
                    Db.query(db => db.$client.unsafe<Row>(sql, params))
                );

            const noLiveHalf = (syncIdSql: string) =>
                `NOT EXISTS (SELECT 1 FROM transactions t WHERE t.${SYNC_ANY_ZONE_SQL} AND t.sync_id = ${syncIdSql}
                    AND t.type = '${TransactionTypeEnum.TRANSFER}' AND t.deleted_at IS NULL
                    AND (t.from_account_id IS NULL OR t.to_account_id IS NULL)
                    AND (json_extract(sync_record.payload, '$.isPersonalOnly') IS NOT 1 OR t.sync_zone = '${PERSONAL_SYNC_ZONE}'))`;
            const unblockedEdit = `sync_zone = '${MOVED_ENTRIES_SYNC_ZONE}' AND ${noLiveHalf('sync_record.sync_id')}
                AND NOT EXISTS (SELECT 1 FROM sync_pending waiting WHERE waiting.${SYNC_ANY_ZONE_SQL}
                    AND waiting.sync_id = sync_record.sync_id AND waiting.record_type = '${SyncRecordTypeEnum.TRANSACTION}'
                    AND (json_extract(sync_record.payload, '$.isPersonalOnly') IS NOT 1
                        OR (waiting.sync_zone = '${PERSONAL_SYNC_ZONE}'
                            AND NULLIF(json_extract(waiting.payload, '$.encryptedFields.movedFrom'), '') IS NULL)))`;

            return {
                hasEditedMerge: (accountLocalId: number, isFetching: boolean) =>
                    Db.unsafeRead<{ readonly id: number }>(
                        `SELECT s.id ${EDITED_MERGES}
                        WHERE (?1 IN (s.from_account_id, s.to_account_id, m.from_account_id, m.to_account_id)
                                OR EXISTS (SELECT 1 FROM transaction_entries e WHERE e.transaction_id IN (s.id, m.id)
                                    AND e.account_id = ?1 AND e.deleted_at IS NULL))
                            AND (?2 OR EXISTS (SELECT 1 FROM sync_pending w WHERE w.sync_zone = s.sync_zone AND w.sync_id IN (s.sync_id, m.sync_id)
                                AND w.missing_record_type = 'accounts'
                                AND NOT EXISTS (SELECT 1 FROM accounts a WHERE a.${SYNC_ANY_ZONE_SQL} AND a.sync_id = w.missing_sync_id)
                                AND NOT ${buildGoneRecordSql('w.sync_zone', 'w.missing_sync_id')})) LIMIT 1`,
                        [accountLocalId, Number(isFetching)]
                    ).pipe(Effect.map(isNotEmptyArray)),
                moveEditedMergeEntries: (accountLocalId: number) =>
                    write<{ readonly id: number }>(
                        'transaction_entries',
                        'update',
                        `WITH moved AS MATERIALIZED (
                            SELECT m.id, old.id AS previous_id, a.id AS account_id, s.id AS source_id,
                                m.consolidation_type AS kind ${EDITED_MERGES}
                            INNER JOIN sync_record r ON r.sync_zone = s.sync_zone AND r.sync_id = s.sync_id
                            INNER JOIN sync_record home ON home.sync_zone = m.sync_zone AND home.sync_id = m.sync_id
                            INNER JOIN accounts old ON old.id = ?
                            INNER JOIN accounts a ON a.id = COALESCE(s.from_account_id, s.to_account_id) AND a.id <> old.id
                            WHERE old.sync_zone = m.sync_zone AND old.is_external = 0
                                AND a.sync_zone = m.sync_zone AND a.is_external = 0 AND a.deleted_at IS NULL AND a.instrument_id = old.instrument_id
                                AND json_extract(r.payload, '$.encryptedFields.consolidationParentTransactionSyncId') = m.sync_id
                                AND json_extract(home.payload, '$.encryptedFields.linkId') IS NULL
                                AND ((m.from_account_id = old.id AND s.to_account_id IS NULL
                                        AND old.sync_id = json_extract(home.payload, '$.encryptedFields.fromAccountSyncId')
                                        AND a.sync_id = json_extract(r.payload, '$.encryptedFields.fromAccountSyncId'))
                                    OR (s.from_account_id IS NULL AND a.sync_id = json_extract(r.payload, '$.encryptedFields.toAccountSyncId')
                                        AND ((m.to_account_id = old.id AND old.sync_id = json_extract(home.payload, '$.encryptedFields.toAccountSyncId'))
                                            OR (${IS_REFUND_COPY}))))
                                AND EXISTS (SELECT 1 FROM transaction_entries e WHERE e.transaction_id = m.id AND e.original_transaction_id = s.id
                                    AND e.account_id = old.id AND e.deleted_at IS NULL)
                            GROUP BY m.id HAVING COUNT(DISTINCT s.id) = 1)
                        UPDATE transaction_entries AS e SET account_id = moved.account_id FROM moved
                        WHERE e.transaction_id = moved.id AND e.account_id = moved.previous_id AND e.sync_zone = '${PERSONAL_SYNC_ZONE}'
                            AND (e.original_transaction_id = moved.source_id OR (moved.kind <> 'REFUND' AND e.original_transaction_id IS NULL))
                        RETURNING transaction_id AS id`,
                        [accountLocalId]
                    ),
                findTransactionsOfAccount: (accountLocalId: number) =>
                    Db.unsafeRead<{ readonly id: number; readonly isMerge: number }>(
                        `SELECT id, consolidation_type IS NOT NULL AS isMerge FROM transactions WHERE deleted_at IS NULL
                            AND (from_account_id = ?1 OR to_account_id = ?1
                                OR id IN (SELECT transaction_id FROM transaction_entries WHERE account_id = ?1))`,
                        [accountLocalId]
                    ),
                findEditedSources: (table: 'transactions' | 'accounts', localId: number) =>
                    Db.unsafeRead<{
                        readonly id: number;
                        readonly syncId: string;
                        readonly syncZone: string;
                        readonly instrumentId: number;
                    }>(
                        `SELECT t.id, t.sync_id AS syncId, t.sync_zone AS syncZone, MIN(a.instrument_id) AS instrumentId
                        FROM transactions t INNER JOIN sync_outbox o ON o.sync_zone = t.sync_zone AND o.sync_id = t.sync_id
                        INNER JOIN accounts a ON a.id IN (t.from_account_id, t.to_account_id)
                        WHERE ${table === 'transactions' ? 't.id = ?1' : '(t.from_account_id = ?1 OR t.to_account_id = ?1)'}
                            AND t.deleted_at IS NULL AND t.consolidation_type IS NULL AND t.consolidation_parent_transaction_id IS NULL
                            AND o.operation = 'SAVE' AND o.changed_columns LIKE '%"transaction_entries"%'
                            AND NOT EXISTS (SELECT 1 FROM json_each(o.changed_columns) WHERE value IN
                                ('from_account_id', 'to_account_id', 'type', 'exchange_rate', 'consolidation_parent_transaction_id'))
                        GROUP BY t.id HAVING COUNT(DISTINCT a.instrument_id) = 1`,
                        [localId]
                    ),
                findLiveCategory: (id: number) =>
                    Db.unsafeRead<HouseholdLabeledRowInterface>(
                        `SELECT id, sync_id AS syncId, sync_zone AS syncZone, parent_id AS parentId, is_default AS isDefault
                            FROM categories WHERE id = ? AND sync_id IS NOT NULL AND deleted_at IS NULL`,
                        [id]
                    ).pipe(Effect.map(rows => rows.at(0) ?? null)),
                matchesInstrument: (ids: readonly number[], instrumentId: number) =>
                    Db.unsafeRead<{ readonly id: number }>(
                        `SELECT id FROM accounts WHERE id IN (SELECT value FROM json_each(?)) AND deleted_at IS NULL AND instrument_id = ?`,
                        [JSON.stringify(ids), instrumentId]
                    ).pipe(Effect.map(rows => rows.length === ids.length)),
                advanceEdits: Effect.fn('SyncLeavingAccountRepository.advanceEdits')(
                    function* (zones: readonly string[], afterId: number) {
                        if (isEmptyArray(zones)) {
                            return [];
                        }

                        const destination = "json_extract(payload, '$.destination')";
                        const awaited = "json_extract(payload, '$.awaited')";
                        const privateDeletion = `${destination} = '${HOUSEHOLD_SYNC_ZONE}' AND json_extract(payload, '$.isAccountDeleted') = 1`;
                        const nextZone = `CASE WHEN ${privateDeletion} AND ${awaited} >= 1 THEN '${PERSONAL_SYNC_ZONE}' ELSE ${destination} END`;
                        const scope = `${unblockedEdit} AND ${nextZone} IN (SELECT value FROM json_each(?))`;
                        const values = [yield* stringifySyncJson(zones)];
                        const limit = `CASE WHEN ${privateDeletion} THEN 2 ELSE 1 END`;
                        const expired = `${awaited} IS ${limit}`;
                        const nextAwaited = zones.includes(PERSONAL_SYNC_ZONE) ? limit : '1';
                        const edits = yield* Db.unsafeRead<{
                            readonly id: number;
                            readonly syncId: string;
                            readonly payload: string;
                            readonly destination: string;
                            readonly isAccountDeleted: number;
                            readonly isPersonalOnly: number;
                        }>(
                            `SELECT rowid AS id, sync_id AS syncId, payload, ${destination} AS destination,
                                json_extract(payload, '$.isAccountDeleted') AS isAccountDeleted,
                                json_extract(payload, '$.isPersonalOnly') IS 1 AS isPersonalOnly
                            FROM sync_record WHERE ${scope} AND ${expired}
                            ORDER BY rowid <= ?, rowid LIMIT 4`,
                            [...values, afterId]
                        );
                        const fresh = `${scope} AND NOT (${expired})`;
                        const waiting = yield* Db.unsafeRead<{ readonly found: number }>(
                            `SELECT 1 AS found FROM sync_record WHERE ${fresh} LIMIT 1`,
                            values
                        );

                        if (isNotEmptyArray(waiting)) {
                            yield* write(
                                'sync_record',
                                'update',
                                `UPDATE sync_record SET payload = json_set(payload, '$.awaited', ${nextAwaited}) WHERE ${fresh}`,
                                values
                            );
                        }

                        return edits;
                    },
                    effect => Db.transaction(effect)
                ),
                findDeliveredPayload: (zone: string, syncId: string) =>
                    Db.unsafeRead<{ readonly payload: string }>(
                        `SELECT r.payload FROM sync_record r INNER JOIN transactions t ON t.sync_zone = r.sync_zone AND t.sync_id = r.sync_id
                        WHERE r.sync_zone = ? AND r.sync_id = ? AND r.payload IS NOT NULL AND t.deleted_at IS NULL`,
                        [zone, syncId]
                    ).pipe(Effect.map(rows => rows.at(0)?.payload)),
                discardEdit: (syncId: string, payload: string) =>
                    write(
                        'sync_record',
                        'delete',
                        `DELETE FROM sync_record WHERE ${unblockedEdit} AND sync_id = ?1 AND payload = ?2 AND ${noLiveHalf('?3')}
                            AND NOT EXISTS (SELECT 1 FROM sync_pending leg WHERE leg.${SYNC_ANY_ZONE_SQL} AND leg.sync_id = ?3
                                AND (json_extract(sync_record.payload, '$.isPersonalOnly') IS NOT 1 OR leg.sync_zone = '${PERSONAL_SYNC_ZONE}'))`,
                        [syncId, payload, deriveTransactionLinkId(syncId)]
                    ),
                hasLeftTransfer: (accountSyncId: string, transactionSyncId: string, isDeletion: boolean) =>
                    Db.unsafeRead<{ readonly found: number }>(
                        `SELECT 1 AS found FROM sync_record WHERE sync_zone = '${HOUSEHOLD_SYNC_ZONE}' AND sync_id = ?1
                            AND record_type = '${SYNC_DELETED_RECORD_TYPE}' AND NOT EXISTS (SELECT 1 FROM accounts WHERE sync_id = ?1)
                            AND (?3 OR EXISTS (SELECT 1 FROM transactions WHERE sync_zone = '${PERSONAL_SYNC_ZONE}' AND sync_id = ?2
                                AND type = '${TransactionTypeEnum.TRANSFER}' AND (from_account_id IS NULL) <> (to_account_id IS NULL)))`,
                        [accountSyncId, transactionSyncId, Number(isDeletion)]
                    ).pipe(Effect.map(isNotEmptyArray)),
                findMergeFamilies: (accountLocalIds: readonly number[]) =>
                    Db.unsafeRead<{ readonly id: number; readonly rootId: number }>(
                        `WITH RECURSIVE family(id, rootId) AS (
                            SELECT id, id FROM transactions WHERE consolidation_type IS NOT NULL AND consolidation_parent_transaction_id IS NULL
                            UNION ALL SELECT s.id, rootId FROM family INNER JOIN transactions s ON s.consolidation_parent_transaction_id = family.id)
                        SELECT id, rootId FROM family
                        WHERE rootId IN (SELECT rootId FROM family INNER JOIN transactions t ON t.id = family.id
                            INNER JOIN json_each(?1) leaving ON leaving.value IN (t.from_account_id, t.to_account_id))`,
                        [JSON.stringify(accountLocalIds)]
                    ),
                findPrivateHalves: (accountLocalId: number, families: readonly { readonly id: number; readonly rootId: number }[]) =>
                    Db.unsafeRead<{ readonly id: number; readonly isCounted: number; readonly hasUncountedFee: number }>(
                        `WITH family AS MATERIALIZED (
                            SELECT json_extract(value, '$.id') AS id, json_extract(value, '$.rootId') AS rootId FROM json_each(?2))
                        SELECT t.id, COALESCE(MIN(CASE WHEN own.type <> '${TransactionEntryTypeEnum.FEE}' THEN ${hasTwinEntry('copy.type = own.type')} END), 0) AS isCounted,
                            COALESCE(MAX(own.type = '${TransactionEntryTypeEnum.FEE}' AND NOT ${hasTwinEntry(
                                `(copy.type = own.type OR copy.amount >= own.amount + (SELECT SUM(principal.amount) FROM transaction_entries principal
                                    WHERE ${isEntryOf('principal', 't')} AND principal.account_id = own.account_id AND principal.type <> own.type))`
                            )}), 0) AS hasUncountedFee
                        FROM transactions t INNER JOIN accounts a ON a.id = ?1 AND a.sync_zone = '${HOUSEHOLD_SYNC_ZONE}'
                        LEFT JOIN transaction_entries own ON ${isEntryOf('own', 't')} AND own.account_id <> ?1
                        WHERE ${namesAccount('t')} AND t.sync_zone = '${PERSONAL_SYNC_ZONE}' AND (own.id IS NOT NULL OR t.deleted_at IS NOT NULL)
                        GROUP BY t.id`,
                        [accountLocalId, JSON.stringify(families)]
                    ),
                keepOnlyFees: (transactionIds: readonly number[]) =>
                    write(
                        'transaction_entries',
                        'delete',
                        `DELETE FROM transaction_entries WHERE transaction_id IN (SELECT value FROM json_each(?1)) AND type <> '${TransactionEntryTypeEnum.FEE}'`,
                        [JSON.stringify(transactionIds)]
                    ),
                removeAccountFrom: (transactionIds: readonly number[], accountLocalId: number) =>
                    Effect.andThen(
                        write(
                            'transaction_entries',
                            'delete',
                            'DELETE FROM transaction_entries WHERE transaction_id IN (SELECT value FROM json_each(?1)) AND account_id = ?2',
                            [JSON.stringify(transactionIds), accountLocalId]
                        ),
                        write(
                            'transactions',
                            'update',
                            `UPDATE transactions SET from_account_id = NULLIF(from_account_id, ?2), to_account_id = NULLIF(to_account_id, ?2)
                            WHERE id IN (SELECT value FROM json_each(?1))`,
                            [JSON.stringify(transactionIds), accountLocalId]
                        )
                    )
            };
        })
    }
) {
    static readonly layer = Layer.effect(SyncLeavingAccountRepository, SyncLeavingAccountRepository.make);
}
