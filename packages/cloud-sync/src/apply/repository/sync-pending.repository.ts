import { Db, HOUSEHOLD_SYNC_ZONE, PERSONAL_SYNC_ZONE, SyncPendingEntityTable, SyncRecordTypeEnum } from '@budgie/contracts';
import { and, eq, gt, inArray, lte, ne, sql } from 'drizzle-orm';
import * as Arr from 'effect/Array';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isEmptyArray, isNotEmptyArray, isPositiveNumber } from '@rnw-community/shared';

import { SYNC_NATURAL_KEY_PROPERTIES } from '../../mapping/constant/sync-natural-key-properties.constant';
import { SYNC_CHUNK_SIZE } from '../constant/sync-chunk-size.constant';
import { SYNC_SCHEMA_PAUSED_MISSING_RECORD_TYPE } from '../constant/sync-schema-paused.constant';
import { SYNC_TABLE_DESCRIPTORS } from '../constant/sync-table-descriptors.constant';

import type { SyncFamilyRecordInterface } from '../interface/sync-family-record.interface';
import type { SyncPausedZoneInterface } from '../interface/sync-paused-zone.interface';
import type { SyncPendingCreateEntityInterface } from '@budgie/contracts';
import type { SQL } from 'drizzle-orm';

const SYNC_ZONES = [PERSONAL_SYNC_ZONE, HOUSEHOLD_SYNC_ZONE];
const IS_NAMED = `x.sync_zone IN ('${SYNC_ZONES.join("', '")}') AND x.sync_id = sync_pending.missing_sync_id`;
const IS_MISSING_ROW_PRESENT = [
    ...Object.keys(SYNC_TABLE_DESCRIPTORS).map(tableName => [tableName, `SELECT 1 FROM "${tableName}" x WHERE ${IS_NAMED}`]),
    ...Object.entries(SYNC_NATURAL_KEY_PROPERTIES).map(([tableName, column]) => [
        tableName,
        `SELECT 1 FROM "${tableName}" x WHERE x."${column}" = sync_pending.missing_sync_id`
    ]),
    ['transactions', `SELECT 1 FROM sync_record x WHERE ${IS_NAMED}`],
    ['transactions', `SELECT 1 FROM sync_pending x WHERE ${IS_NAMED}`]
]
    .map(([tableName, query]) => `(sync_pending.missing_record_type = '${tableName}' AND EXISTS (${query}))`)
    .join(' OR ');

const removePendingByCondition = (condition: SQL | undefined) => Db.query(db => db.delete(SyncPendingEntityTable).where(condition));

const forEachPendingKeyChunk = <A, E, R>(
    keys: readonly { readonly syncZone: string; readonly syncId: string }[],
    runChunk: (condition: SQL | undefined) => Effect.Effect<A, E, R>
) =>
    Effect.forEach(Object.entries(Arr.groupBy(keys, ({ syncZone }) => syncZone)), ([syncZone, zoneKeys]) =>
        Effect.forEach(
            Arr.chunksOf(
                zoneKeys.map(({ syncId }) => syncId),
                SYNC_CHUNK_SIZE
            ),
            chunk => runChunk(and(eq(SyncPendingEntityTable.syncZone, syncZone), inArray(SyncPendingEntityTable.syncId, chunk)))
        )
    );

export class SyncPendingRepository extends Context.Service<SyncPendingRepository>()('@budgie/cloud-sync/SyncPendingRepository', {
    make: Effect.succeed({
        findFamilyRecords: (linkId: string) => {
            const pattern = `%"linkId":"${linkId}"%`;

            return Db.unsafeRead<SyncFamilyRecordInterface>(
                `SELECT sync_zone AS syncZone, sync_id AS syncId, payload, system_fields AS systemFields, 0 AS isPending
                    FROM sync_record WHERE record_type IN (?, ?) AND payload LIKE ?
                    UNION ALL
                    SELECT sync_zone, sync_id, payload, system_fields, 1
                    FROM sync_pending WHERE record_type IN (?, ?) AND missing_record_type <> ? AND payload LIKE ?`,
                [
                    SyncRecordTypeEnum.TRANSACTION,
                    SyncRecordTypeEnum.TRANSACTION_LEG,
                    pattern,
                    SyncRecordTypeEnum.TRANSACTION,
                    SyncRecordTypeEnum.TRANSACTION_LEG,
                    SYNC_SCHEMA_PAUSED_MISSING_RECORD_TYPE,
                    pattern
                ]
            );
        },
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
        removePending: (syncZone: string, syncId: string) =>
            removePendingByCondition(and(eq(SyncPendingEntityTable.syncZone, syncZone), eq(SyncPendingEntityTable.syncId, syncId))),
        removePendingBatch: (keys: readonly { readonly syncZone: string; readonly syncId: string }[]) =>
            isNotEmptyArray(keys) ? forEachPendingKeyChunk(keys, removePendingByCondition) : Effect.void,
        removePausedDeletion: (syncZone: string, syncId: string) =>
            removePendingByCondition(
                and(
                    eq(SyncPendingEntityTable.syncZone, syncZone),
                    eq(SyncPendingEntityTable.syncId, syncId),
                    eq(SyncPendingEntityTable.missingRecordType, SYNC_SCHEMA_PAUSED_MISSING_RECORD_TYPE),
                    sql`json_extract(${SyncPendingEntityTable.payload}, '$.deletion') = 1`
                )
            ),
        findPendingByKeys: (keys: readonly { readonly syncZone: string; readonly syncId: string }[]) =>
            isEmptyArray(keys)
                ? Effect.succeed([])
                : forEachPendingKeyChunk(keys, condition => Db.query(db => db.select().from(SyncPendingEntityTable).where(condition))).pipe(
                      Effect.map(batches => batches.flat(2))
                  ),
        findPendingWaitingFor: (missingSyncIds: readonly string[], limit: number) =>
            isEmptyArray(missingSyncIds) || !isPositiveNumber(limit)
                ? Effect.succeed([])
                : Db.query(db =>
                      db
                          .select()
                          .from(SyncPendingEntityTable)
                          .where(
                              and(
                                  sql`${SyncPendingEntityTable.missingSyncId} IN (SELECT value FROM json_each(${JSON.stringify(missingSyncIds)}))`,
                                  ne(SyncPendingEntityTable.missingRecordType, SYNC_SCHEMA_PAUSED_MISSING_RECORD_TYPE)
                              )
                          )
                          .orderBy(SyncPendingEntityTable.id)
                          .limit(limit)
                  ),
        findPendingByMissingType: (missingRecordType: string) =>
            Db.query(db =>
                db
                    .select()
                    .from(SyncPendingEntityTable)
                    .where(eq(SyncPendingEntityTable.missingRecordType, missingRecordType))
                    .orderBy(SyncPendingEntityTable.id)
            ),
        findLastPendingId: Db.unsafeRead<{ readonly id: number | null }>('SELECT MAX(id) AS id FROM sync_pending').pipe(
            Effect.map(rows => rows[0].id ?? 0)
        ),
        findResolvablePending: (afterId: number, lastId: number, limit: number) =>
            Db.query(db =>
                db
                    .select()
                    .from(SyncPendingEntityTable)
                    .where(
                        and(
                            gt(SyncPendingEntityTable.id, afterId),
                            lte(SyncPendingEntityTable.id, lastId),
                            sql.raw(`(${IS_MISSING_ROW_PRESENT})`)
                        )
                    )
                    .orderBy(SyncPendingEntityTable.id)
                    .limit(limit)
            ),
        hasSplitLeg: (linkId: string) =>
            Db.unsafeRead<{ readonly found: number }>(
                `SELECT 1 AS found FROM sync_record WHERE sync_id = ? AND record_type = ?
                    UNION ALL
                    SELECT 1 FROM sync_pending WHERE sync_zone IN (?, ?) AND sync_id = ? AND record_type = ?
                    LIMIT 1`,
                [linkId, SyncRecordTypeEnum.TRANSACTION_LEG, ...SYNC_ZONES, linkId, SyncRecordTypeEnum.TRANSACTION_LEG]
            ).pipe(Effect.map(isNotEmptyArray)),
        countPending: Db.unsafeRead<{ readonly total: number }>(
            `SELECT COUNT(*) AS total FROM sync_pending WHERE missing_record_type <> ?`,
            [SYNC_SCHEMA_PAUSED_MISSING_RECORD_TYPE]
        ).pipe(Effect.map(rows => rows[0].total)),
        findPausedZones: (supportedVersion: number) =>
            Db.unsafeRead<SyncPausedZoneInterface>(
                `SELECT sync_zone AS syncZone, MAX(json_extract(payload, '$.schemaVersion')) AS requiredSchemaVersion
                    FROM sync_pending WHERE missing_record_type = ?
                    GROUP BY sync_zone HAVING MAX(json_extract(payload, '$.schemaVersion')) > ?
                    ORDER BY sync_zone`,
                [SYNC_SCHEMA_PAUSED_MISSING_RECORD_TYPE, supportedVersion]
            )
    })
}) {
    static readonly layer = Layer.effect(SyncPendingRepository, SyncPendingRepository.make);
}
