import {
    Db,
    HOUSEHOLD_SYNC_ZONE,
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

import { SYNC_ANY_ZONE_SQL } from '../constant/sync-any-zone-sql.constant';
import { stringifySyncJson } from '../utils/stringify-sync-json.util';

import type { HouseholdLabeledRowInterface } from '../../share/interface/household-labeled-row.interface';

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
            const write = (tableName: string, type: 'update' | 'delete', sql: string, params: (string | number)[]) =>
                Db.mutation(
                    { type, tables: [tableName] },
                    Db.query(db => db.$client.unsafe(sql, params))
                );

            return {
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
                expireEdits: Effect.fn('SyncLeavingAccountRepository.expireEdits')(
                    function* (store: string, zones: readonly string[]) {
                        if (isEmptyArray(zones)) {
                            return;
                        }

                        const scope = `sync_zone = ? AND (payload IS NULL OR (json_extract(payload, '$.destination') IN (SELECT value FROM json_each(?))
                        AND NOT EXISTS (SELECT 1 FROM sync_pending waiting WHERE waiting.${SYNC_ANY_ZONE_SQL}
                            AND waiting.sync_id = sync_record.sync_id AND waiting.record_type = '${SyncRecordTypeEnum.TRANSACTION}'
                            AND (waiting.sync_zone = json_extract(sync_record.payload, '$.destination') OR json_extract(sync_record.payload, '$.isAccountDeleted') = 1))))`;
                        const values = [store, yield* stringifySyncJson(zones)];
                        const expired = "(payload IS NULL OR json_extract(payload, '$.awaited') IS 1)";
                        const states = yield* Db.unsafeRead<{ readonly expired: number }>(
                            `SELECT DISTINCT ${expired} AS expired FROM sync_record WHERE ${scope}`,
                            values
                        );

                        if (states.some(state => state.expired === 1)) {
                            yield* write('sync_record', 'delete', `DELETE FROM sync_record WHERE ${scope} AND ${expired}`, values);
                        }
                        if (states.some(state => state.expired === 0)) {
                            yield* write(
                                'sync_record',
                                'update',
                                `UPDATE sync_record SET payload = json_set(payload, '$.awaited', 1) WHERE ${scope}`,
                                values
                            );
                        }
                    },
                    effect => Db.transaction(effect)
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
