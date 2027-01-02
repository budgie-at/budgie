import {
    Db,
    HOUSEHOLD_SYNC_ZONE,
    PERSONAL_SYNC_ZONE,
    SYNC_DELETED_RECORD_TYPE,
    SyncDocStoreEnum,
    SyncPendingEntityTable,
    SyncRecordEntityTable
} from '@budgie/contracts';
import { and, between, eq, inArray, like, ne, sql } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { SYNC_NATURAL_KEY_PROPERTIES } from '../../mapping/constant/sync-natural-key-properties.constant';
import { SYNC_ANY_ZONE_SQL } from '../constant/sync-any-zone-sql.constant';
import { SYNC_AWAITED_MISSING_RECORD_TYPE } from '../constant/sync-awaited.constant';
import { SYNC_SCHEMA_PAUSED_MISSING_RECORD_TYPE } from '../constant/sync-schema-paused.constant';
import { SYNC_TABLE_DESCRIPTORS } from '../constant/sync-table-descriptors.constant';
import { buildGoneRecordSql } from '../utils/build-gone-record-sql.util';

import type { SyncPausedZoneInterface } from '../interface/sync-paused-zone.interface';
import type { SyncPendingCreateEntityInterface } from '@budgie/contracts';
import type { SQL } from 'drizzle-orm';

const IS_NAMED = `x.${SYNC_ANY_ZONE_SQL} AND x.sync_id = sync_pending.missing_sync_id`;
const IS_MISSING_ROW_PRESENT = [
    ...Object.keys(SYNC_TABLE_DESCRIPTORS).flatMap(tableName => [
        [tableName, `SELECT 1 FROM "${tableName}" x WHERE ${IS_NAMED}`],
        [tableName, `SELECT 1 FROM sync_record x WHERE ${IS_NAMED} AND x.record_type = '${SYNC_DELETED_RECORD_TYPE}'`]
    ]),
    ...Object.entries(SYNC_NATURAL_KEY_PROPERTIES).map(([tableName, column]) => [
        tableName,
        `SELECT 1 FROM "${tableName}" x WHERE x."${column}" = sync_pending.missing_sync_id`
    ]),
    ['transactions', `SELECT 1 FROM sync_record x WHERE ${IS_NAMED}`],
    ['transactions', `SELECT 1 FROM sync_pending x WHERE ${IS_NAMED}`]
]
    .map(([tableName, query]) => `(sync_pending.missing_record_type = '${tableName}' AND EXISTS (${query}))`)
    .join(' OR ');

const MOVED_TO = `json_extract(sync_pending.payload, '$.encryptedFields.movedTo')`;
const IS_MOVE_GONE = buildGoneRecordSql(MOVED_TO, 'sync_pending.sync_id');
const IS_APPLY_PENDING = ne(SyncPendingEntityTable.syncZone, SyncDocStoreEnum.OWN);

const isAwaitedIn = (syncZones: readonly string[]) =>
    and(
        eq(SyncPendingEntityTable.missingRecordType, SYNC_AWAITED_MISSING_RECORD_TYPE),
        inArray(SyncPendingEntityTable.syncZone, syncZones)
    );

const findPendingPage = (condition: SQL | undefined, limit = Number.MAX_SAFE_INTEGER, afterId = 0, lastId = Number.MAX_SAFE_INTEGER) =>
    Db.query(db =>
        db
            .select()
            .from(SyncPendingEntityTable)
            .where(and(between(SyncPendingEntityTable.id, afterId + 1, lastId), condition))
            .orderBy(SyncPendingEntityTable.id)
            .limit(limit)
    );

const removePendingByCondition = (condition: SQL | undefined) => Db.query(db => db.delete(SyncPendingEntityTable).where(condition));

const isPendingKey = (keys: ReadonlyArray<{ readonly syncZone: string; readonly syncId: string }>) =>
    sql`(${SyncPendingEntityTable.syncZone}, ${SyncPendingEntityTable.syncId}) IN (
        SELECT json_extract(value, '$.syncZone'), json_extract(value, '$.syncId') FROM json_each(${JSON.stringify(keys)}))`;

export class SyncPendingRepository extends Context.Service<SyncPendingRepository>()('@budgie/cloud-sync/SyncPendingRepository', {
    make: Effect.succeed({
        findHeldTransferIds: (syncIds: readonly string[]) =>
            Db.unsafeRead<{ readonly syncId: string }>(
                `SELECT value AS syncId FROM json_each(?1) WHERE EXISTS (
                    SELECT 1 FROM sync_pending WHERE sync_zone = ?2 AND sync_id = value)`,
                [JSON.stringify(syncIds), SyncDocStoreEnum.OWN]
            ).pipe(Effect.map(rows => rows.map(({ syncId }) => syncId))),
        takeHeldTransfers: (syncIds: readonly string[]) =>
            Db.query(db =>
                db
                    .delete(SyncPendingEntityTable)
                    .where(
                        and(
                            eq(SyncPendingEntityTable.syncZone, SyncDocStoreEnum.OWN),
                            sql`(sync_id IN (SELECT value FROM json_each(${JSON.stringify(syncIds)}))
                                OR missing_sync_id IN (SELECT value FROM json_each(${JSON.stringify(syncIds)})))`
                        )
                    )
                    .returning({
                        syncId: SyncPendingEntityTable.syncId,
                        recordType: SyncPendingEntityTable.recordType,
                        payload: SyncPendingEntityTable.payload,
                        tag: SyncPendingEntityTable.systemFields
                    })
            ),
        addPending: (input: SyncPendingCreateEntityInterface) =>
            Db.query(db =>
                db
                    .insert(SyncPendingEntityTable)
                    .values(input)
                    .onConflictDoUpdate({
                        target: [SyncPendingEntityTable.syncZone, SyncPendingEntityTable.syncId],
                        set: {
                            recordType: input.recordType,
                            missingRecordType: input.missingRecordType,
                            missingSyncId: input.missingSyncId,
                            systemFields: input.systemFields ?? null,
                            payload: input.payload
                        }
                    })
            ),
        removePending: (syncZone: string, syncId: string) => removePendingByCondition(isPendingKey([{ syncZone, syncId }])),
        removePendingBatch: (keys: Parameters<typeof isPendingKey>[0]) => removePendingByCondition(isPendingKey(keys)),
        removePendingOfType: (recordType: string) => removePendingByCondition(eq(SyncPendingEntityTable.recordType, recordType)),
        removeAppliedPending: (keys: Parameters<typeof isPendingKey>[0]) =>
            removePendingByCondition(
                and(isPendingKey(keys), ne(SyncPendingEntityTable.missingRecordType, SYNC_SCHEMA_PAUSED_MISSING_RECORD_TYPE))
            ),
        removePausedDeletion: (syncZone: string, syncId: string) =>
            removePendingByCondition(
                and(
                    isPendingKey([{ syncZone, syncId }]),
                    eq(SyncPendingEntityTable.missingRecordType, SYNC_SCHEMA_PAUSED_MISSING_RECORD_TYPE),
                    sql`json_extract(${SyncPendingEntityTable.payload}, '$.deletion') = 1`
                )
            ),
        findPendingByKeys: (keys: Parameters<typeof isPendingKey>[0]) => findPendingPage(isPendingKey(keys)),
        findPendingWaitingFor: (missingSyncIds: readonly string[], limit: number) =>
            findPendingPage(
                and(
                    IS_APPLY_PENDING,
                    sql`${SyncPendingEntityTable.missingSyncId} IN (SELECT value FROM json_each(${JSON.stringify(missingSyncIds)}))`,
                    ne(SyncPendingEntityTable.missingRecordType, SYNC_SCHEMA_PAUSED_MISSING_RECORD_TYPE)
                ),
                limit
            ),
        findPendingNaming: (missingSyncIds: readonly string[]) =>
            findPendingPage(
                and(
                    IS_APPLY_PENDING,
                    sql`EXISTS (SELECT 1 FROM json_each(${JSON.stringify(missingSyncIds)})
                        WHERE instr(',' || ${SyncPendingEntityTable.missingSyncId} || ',', ',' || value || ',') > 0)`
                )
            ),
        findSchemaPaused: findPendingPage(eq(SyncPendingEntityTable.missingRecordType, SYNC_SCHEMA_PAUSED_MISSING_RECORD_TYPE)),
        findLastPendingId: Db.unsafeRead<{ readonly id: number | null }>('SELECT MAX(id) AS id FROM sync_pending').pipe(
            Effect.map(rows => rows[0].id ?? 0)
        ),
        findResolvablePending: (afterId: number, lastId: number, limit: number) =>
            findPendingPage(and(IS_APPLY_PENDING, sql.raw(`(${IS_MISSING_ROW_PRESENT}) AND NOT ${IS_MOVE_GONE}`)), limit, afterId, lastId),
        findStaleMoves: Db.query(db =>
            db
                .select({
                    syncZone: SyncRecordEntityTable.syncZone,
                    syncId: SyncRecordEntityTable.syncId,
                    recordType: SyncRecordEntityTable.recordType,
                    systemFields: SyncRecordEntityTable.systemFields,
                    payload: sql<string>`${SyncRecordEntityTable.payload}`
                })
                .from(SyncRecordEntityTable)
                .where(
                    and(
                        eq(SyncRecordEntityTable.syncZone, PERSONAL_SYNC_ZONE),
                        like(SyncRecordEntityTable.payload, '%"movedTo"%'),
                        sql`json_extract(${SyncRecordEntityTable.payload}, '$.encryptedFields.movedTo') IS NOT NULL`,
                        sql`json_extract(${SyncRecordEntityTable.payload}, '$.encryptedFields.deletedAt') IS NULL`,
                        sql`NOT EXISTS (SELECT 1 FROM sync_pending waiting
                            WHERE waiting.${sql.raw(SYNC_ANY_ZONE_SQL)} AND waiting.sync_id = ${SyncRecordEntityTable.syncId})`,
                        sql`NOT EXISTS (SELECT 1 FROM sync_record newer WHERE newer.sync_zone = ${HOUSEHOLD_SYNC_ZONE}
                            AND newer.sync_id = ${SyncRecordEntityTable.syncId} AND newer.record_type <> ${SYNC_DELETED_RECORD_TYPE})`
                    )
                )
        ),
        awaitGoneMoves: (syncZones: readonly string[]) =>
            Db.query(db =>
                db
                    .update(SyncPendingEntityTable)
                    .set({ missingRecordType: SYNC_AWAITED_MISSING_RECORD_TYPE })
                    .where(
                        and(
                            ne(SyncPendingEntityTable.missingRecordType, SYNC_SCHEMA_PAUSED_MISSING_RECORD_TYPE),
                            inArray(sql.raw(MOVED_TO), syncZones),
                            sql.raw(IS_MOVE_GONE)
                        )
                    )
            ),
        findAwaited: (syncZones: readonly string[], afterId: number, lastId: number, limit: number) =>
            findPendingPage(isAwaitedIn(syncZones), limit, afterId, lastId),
        countPending: Db.unsafeRead<{ readonly total: number }>(
            `SELECT COUNT(*) AS total FROM sync_pending WHERE missing_record_type <> ?`,
            [SYNC_SCHEMA_PAUSED_MISSING_RECORD_TYPE]
        ).pipe(Effect.map(rows => rows[0].total)),
        findPausedZones: (supportedVersion: number) =>
            Db.unsafeRead<SyncPausedZoneInterface>(
                `SELECT sync_zone AS syncZone, MAX(json_extract(payload, '$.schemaVersion')) AS requiredSchemaVersion
                    FROM sync_pending WHERE missing_record_type = ?
                    GROUP BY sync_zone HAVING MAX(json_extract(payload, '$.schemaVersion')) > ? ORDER BY sync_zone`,
                [SYNC_SCHEMA_PAUSED_MISSING_RECORD_TYPE, supportedVersion]
            )
    })
}) {
    static readonly layer = Layer.effect(SyncPendingRepository, SyncPendingRepository.make);
}
