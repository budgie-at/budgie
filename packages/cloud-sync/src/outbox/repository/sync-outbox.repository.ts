import {
    MOVED_TO_TOMBSTONE_SQL,
    MOVED_TO_TOMBSTONE_PARAMETERS,
    HOUSEHOLD_SYNC_ZONE,
    PERSONAL_SYNC_ZONE,
    SYNC_DELETED_RECORD_TYPE,
    Db,
    SyncRecordTypeEnum,
    SyncOutboxEntityTable,
    SyncOutboxOperationEnum,
    SYNC_MOVED_FROM_MARKER_PREFIX,
    SYNC_MOVED_TO_MARKER_PREFIX
} from '@budgie/contracts';
import { and, asc, count, eq, inArray, or, sql } from 'drizzle-orm';
import * as Arr from 'effect/Array';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import { SYNC_AWAITED_MISSING_RECORD_TYPE } from '../../apply/constant/sync-awaited.constant';
import { stringifySyncJson } from '../../apply/utils/stringify-sync-json.util';
import { SYNC_RECORD_DEFINITIONS } from '../../mapping/constant/sync-record-definitions.constant';

import type { SyncOutboxTransactionRowType } from '../type/sync-outbox-transaction-row.type';
import type { SyncOutboxCreateEntityInterface } from '@budgie/contracts';
import type { SQLiteColumn } from 'drizzle-orm/sqlite-core';

export class SyncOutboxRepository extends Context.Service<SyncOutboxRepository>()('@budgie/cloud-sync/SyncOutboxRepository', {
    make: Effect.sync(() => {
        const pendingSortLimit = 1000;
        const readColumn = <TColumn extends SQLiteColumn>(column: TColumn) => sql`${column}`.mapWith(column);
        const mergeIntoPending = {
            target: [SyncOutboxEntityTable.syncZone, SyncOutboxEntityTable.syncId],
            set: {
                operation: sql`excluded.operation`,
                changedColumns: sql`CASE WHEN excluded.operation = 'DELETE' OR ${SyncOutboxEntityTable.operation} = 'DELETE' THEN excluded.changed_columns ELSE (SELECT json_group_array(value) FROM (SELECT value FROM json_each(${SyncOutboxEntityTable.changedColumns}) UNION SELECT value FROM json_each(excluded.changed_columns) ORDER BY value)) END`,
                syncRevision: sql`${SyncOutboxEntityTable.syncRevision} + 1`
            }
        };

        const enqueueRows = Effect.fnUntraced(function* (syncZone: string, isUnrecordedOnly: boolean) {
            const definitions = Object.values(SYNC_RECORD_DEFINITIONS).filter(
                ({ recordType }) => recordType !== SyncRecordTypeEnum.TRANSACTION_LEG
            );

            yield* Db.mutation(
                { type: 'insert', tables: ['sync_outbox'] },
                Effect.forEach(
                    definitions,
                    definition => {
                        const { tableName } = definition.parent;
                        const unrecordedCondition = isUnrecordedOnly
                            ? `AND NOT EXISTS (SELECT 1 FROM sync_record WHERE sync_record.sync_zone = ${tableName}.sync_zone AND sync_record.sync_id = ${tableName}.sync_id AND sync_record.record_type <> '${SYNC_DELETED_RECORD_TYPE}')
                                AND NOT EXISTS (SELECT 1 FROM sync_pending WHERE sync_pending.sync_zone = ${tableName}.sync_zone AND sync_pending.sync_id = ${tableName}.sync_id)`
                            : '';

                        return Db.query(db =>
                            db.$client.unsafe(
                                `INSERT INTO sync_outbox (record_type, sync_zone, sync_id, operation, changed_columns)
                                SELECT ?, sync_zone, sync_id, 'SAVE', '[]' FROM ${tableName}
                                WHERE sync_id IS NOT NULL AND sync_zone = ? ${unrecordedCondition}
                                ON CONFLICT (sync_zone, sync_id) DO NOTHING`,
                                [definition.recordType, syncZone]
                            )
                        );
                    },
                    { discard: true }
                )
            );
            if (syncZone === PERSONAL_SYNC_ZONE) {
                yield* Db.mutation(
                    { type: 'insert', tables: ['sync_outbox'] },
                    Db.query(db =>
                        db.$client.unsafe(
                            `INSERT INTO sync_outbox (record_type, sync_zone, sync_id, operation, changed_columns)
                 SELECT record_type, sync_zone, sync_id, 'DELETE', json_array(? || json_extract(payload, '$.encryptedFields.movedTo'))
                 FROM sync_record WHERE ${MOVED_TO_TOMBSTONE_SQL}
                 ON CONFLICT (sync_zone, sync_id) DO NOTHING`,
                            [SYNC_MOVED_TO_MARKER_PREFIX, ...MOVED_TO_TOMBSTONE_PARAMETERS]
                        )
                    )
                );
            }
        });

        const enqueue = (
            input: Pick<SyncOutboxCreateEntityInterface, 'recordType' | 'syncZone' | 'syncId' | 'operation' | 'changedColumns'>
        ) => Db.query(db => db.insert(SyncOutboxEntityTable).values(input).onConflictDoUpdate(mergeIntoPending));

        const buildSave = (syncZone: string, syncId: string, changedColumns: readonly string[]) => ({
            syncZone,
            syncId,
            operation: SyncOutboxOperationEnum.SAVE,
            changedColumns: JSON.stringify(changedColumns)
        });

        const buildMove = (syncId: string, from: string, to: string) => [
            buildSave(to, syncId, [`${SYNC_MOVED_FROM_MARKER_PREFIX}${from}`]),
            {
                syncZone: from,
                syncId,
                operation: SyncOutboxOperationEnum.DELETE,
                changedColumns: JSON.stringify(to === HOUSEHOLD_SYNC_ZONE ? [`${SYNC_MOVED_TO_MARKER_PREFIX}${to}`] : [])
            }
        ];

        const buildTransactionRows = ({ syncZone, syncId, changedColumns = [], movedFrom }: SyncOutboxTransactionRowType) =>
            isDefined(movedFrom) ? buildMove(syncId, movedFrom, syncZone) : [buildSave(syncZone, syncId, changedColumns)];

        return {
            enqueue,
            enqueueSave: (recordType: SyncRecordTypeEnum, syncZone: string, syncId: string, changedColumns: readonly string[]) =>
                enqueue({ recordType, ...buildSave(syncZone, syncId, changedColumns) }),
            enqueueMove: (recordType: SyncRecordTypeEnum, syncId: string, from: string, to: string) =>
                Effect.forEach(buildMove(syncId, from, to), row => enqueue({ recordType, ...row }), { discard: true }),
            enqueueTransactionSaves: Effect.fn('SyncOutboxRepository.enqueueTransactionSaves')(function* (
                transactions: readonly { readonly syncZone: string; readonly syncId: string }[],
                columns: readonly string[] = []
            ) {
                const changedColumns = yield* stringifySyncJson(columns);

                yield* Effect.forEach(
                    transactions,
                    ({ syncZone, syncId }) =>
                        enqueue({
                            recordType: SyncRecordTypeEnum.TRANSACTION,
                            syncZone,
                            syncId,
                            operation: SyncOutboxOperationEnum.SAVE,
                            changedColumns
                        }),
                    { discard: true }
                );
            }),
            enqueueTransactions: (rows: readonly SyncOutboxTransactionRowType[]) =>
                isNotEmptyArray(rows)
                    ? Db.query(db =>
                          db
                              .insert(SyncOutboxEntityTable)
                              .select(
                                  sql`SELECT NULL, ${SyncRecordTypeEnum.TRANSACTION}, value ->> 'syncZone', value ->> 'syncId', value ->> 'operation', value ->> 'changedColumns', 1, unixepoch()
                                      FROM json_each(${JSON.stringify(rows.flatMap(buildTransactionRows))}) WHERE true`
                              )
                              .onConflictDoUpdate({
                                  ...mergeIntoPending,
                                  setWhere: sql`excluded.operation = 'DELETE' OR excluded.changed_columns <> '[]'`
                              })
                      )
                    : Effect.void,
            replaceChangedColumns: (syncZone: string, syncId: string, changedColumns: string) =>
                Db.query(db =>
                    db
                        .update(SyncOutboxEntityTable)
                        .set({ changedColumns, syncRevision: sql`${SyncOutboxEntityTable.syncRevision} + 1` })
                        .where(and(eq(SyncOutboxEntityTable.syncZone, syncZone), eq(SyncOutboxEntityTable.syncId, syncId)))
                ),
            findPending: Effect.fn('SyncOutboxRepository.findPending')(function* (limit: number, sendableZones: readonly string[]) {
                const table = SyncOutboxEntityTable;
                const isSendable = inArray(table.syncZone, [...sendableZones]);
                const byZone = sql`${table} INDEXED BY sync_outbox_record_unq`;
                const beyondSortLimit = yield* Db.query(db =>
                    db
                        .select({ isFound: sql`1` })
                        .from(byZone)
                        .where(isSendable)
                        .limit(1)
                        .offset(pendingSortLimit)
                );

                return yield* Db.query(db =>
                    db
                        .select({
                            id: readColumn(table.id),
                            recordType: readColumn(table.recordType),
                            syncZone: readColumn(table.syncZone),
                            syncId: readColumn(table.syncId),
                            operation: readColumn(table.operation),
                            changedColumns: readColumn(table.changedColumns),
                            syncRevision: readColumn(table.syncRevision),
                            createdAt: readColumn(table.createdAt)
                        })
                        .from(isNotEmptyArray(beyondSortLimit) ? sql`${table} NOT INDEXED` : byZone)
                        .where(
                            and(
                                isSendable,
                                sql`(${table.operation} <> ${SyncOutboxOperationEnum.DELETE} OR NOT EXISTS (
                                    SELECT 1 FROM sync_outbox destination, json_each(destination.changed_columns) marker
                                    WHERE destination.sync_zone IN (${PERSONAL_SYNC_ZONE}, ${HOUSEHOLD_SYNC_ZONE})
                                        AND destination.sync_id = ${table.syncId}
                                        AND marker.value = ${SYNC_MOVED_FROM_MARKER_PREFIX} || ${table.syncZone}
                                )) AND (${table.operation} = ${SyncOutboxOperationEnum.DELETE} OR instr(${table.changedColumns}, ${SYNC_MOVED_FROM_MARKER_PREFIX}) > 0 OR NOT EXISTS (
                                    SELECT 1 FROM sync_pending held
                                    WHERE held.sync_zone = ${table.syncZone} AND held.sync_id = ${table.syncId}
                                        AND (${table.changedColumns} = '[]' OR held.missing_record_type = ${SYNC_AWAITED_MISSING_RECORD_TYPE}
                                            OR json_extract(held.payload, '$.encryptedFields.consolidationParentTransactionSyncId') = held.missing_sync_id
                                            OR json_extract(held.payload, '$.encryptedFields.movedTo') IS NOT NULL)
                                ))`
                            )
                        )
                        .orderBy(asc(table.id))
                        .limit(limit)
                );
            }),
            acknowledge: (syncZone: string, syncId: string, syncRevision: number) =>
                Db.query(db =>
                    db
                        .delete(SyncOutboxEntityTable)
                        .where(
                            and(
                                eq(SyncOutboxEntityTable.syncZone, syncZone),
                                eq(SyncOutboxEntityTable.syncId, syncId),
                                eq(SyncOutboxEntityTable.syncRevision, syncRevision)
                            )
                        )
                ),
            acknowledgeBatch: Effect.fn('SyncOutboxRepository.acknowledgeBatch')(function* (
                items: readonly { readonly syncZone: string; readonly syncId: string; readonly syncRevision: number }[]
            ) {
                if (!isNotEmptyArray(items)) {
                    return;
                }

                yield* Effect.forEach(
                    Arr.chunksOf(items, 200),
                    chunk =>
                        Db.query(db =>
                            db
                                .delete(SyncOutboxEntityTable)
                                .where(
                                    or(
                                        ...chunk.map(({ syncZone, syncId, syncRevision }) =>
                                            and(
                                                eq(SyncOutboxEntityTable.syncZone, syncZone),
                                                eq(SyncOutboxEntityTable.syncId, syncId),
                                                eq(SyncOutboxEntityTable.syncRevision, syncRevision)
                                            )
                                        )
                                    )
                                )
                        ),
                    { discard: true }
                );
            }),
            uploadDeletionsOfAccount: (accountLocalId: number) =>
                Db.mutation(
                    { type: 'update', tables: ['sync_outbox'] },
                    Db.query(db =>
                        db.$client.unsafe(
                            `UPDATE sync_outbox SET operation = 'DELETE', changed_columns = '[]', sync_revision = sync_revision + 1
                            WHERE operation = 'SAVE' AND changed_columns LIKE '%"deleted_at"%' AND (sync_zone, sync_id) IN (
                                SELECT sync_zone, sync_id FROM transactions
                                WHERE (from_account_id = ?1 OR to_account_id = ?1) AND deleted_at IS NOT NULL
                                    AND consolidation_parent_transaction_id IS NULL
                                    AND NOT EXISTS (SELECT 1 FROM transaction_entries e WHERE e.transaction_id = transactions.id)
                                    AND NOT EXISTS (SELECT 1 FROM accounts a WHERE a.id IN (from_account_id, to_account_id) AND a.is_external = 1))`,
                            [accountLocalId]
                        )
                    )
                ),
            removeSavesOfLeftovers: Db.mutation(
                { type: 'delete', tables: ['sync_outbox'] },
                Db.query(db =>
                    db.$client.unsafe(
                        `DELETE FROM sync_outbox WHERE operation = 'SAVE' AND CASE record_type
                            WHEN 'Transaction' THEN NOT EXISTS (SELECT 1 FROM transactions x WHERE x.sync_zone = sync_outbox.sync_zone AND x.sync_id = sync_outbox.sync_id)
                                OR EXISTS (SELECT 1 FROM transactions x WHERE x.sync_zone = sync_outbox.sync_zone AND x.sync_id = sync_outbox.sync_id
                                    AND x.deleted_at IS NULL AND x.consolidation_parent_transaction_id IS NULL
                                    AND NOT EXISTS (SELECT 1 FROM transaction_entries e WHERE e.transaction_id = x.id OR e.original_transaction_id = x.id))
                            WHEN 'DebtEvent' THEN NOT EXISTS (SELECT 1 FROM debt_events x WHERE x.sync_zone = sync_outbox.sync_zone AND x.sync_id = sync_outbox.sync_id) END`
                    )
                )
            ),
            enqueueAll: (syncZone: string) => enqueueRows(syncZone, false),
            enqueueUnrecorded: (syncZone: string) => enqueueRows(syncZone, true),
            countPending: Db.query(db => db.select({ total: count() }).from(SyncOutboxEntityTable)).pipe(Effect.map(([row]) => row.total))
        };
    })
}) {
    static readonly layer = Layer.effect(SyncOutboxRepository, SyncOutboxRepository.make);
}
