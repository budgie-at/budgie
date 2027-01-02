import { and, eq, inArray, ne, or, sql } from 'drizzle-orm';
import * as Arr from 'effect/Array';
import * as Clock from 'effect/Clock';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined, isEmptyArray, isNotEmptyArray } from '@rnw-community/shared';

import { Db } from '../../@generic/service/db.service';
import { ARCHIVED_SYSTEM_FIELDS_PREFIX } from '../constant/archived-system-fields-prefix.constant';
import { HOUSEHOLD_SYNC_ZONE } from '../constant/household-sync-zone.constant';
import { MOVED_ENTRIES_SYNC_ZONE } from '../constant/moved-entries-sync-zone.constant';
import { PERSONAL_SYNC_ZONE } from '../constant/personal-sync-zone.constant';
import { SYNC_DELETED_HALF_FIELD } from '../constant/sync-deleted-half-field.constant';
import { SYNC_DELETED_RECORD_TYPE } from '../constant/sync-deleted-record-type.constant';
import { SyncRecordTypeEnum } from '../enum/sync-record-type.enum';
import { SyncRecordEntityTable } from '../table/sync-record-entity.table';
import { buildSyncLinkIdSql } from '../utils/build-sync-link-id-sql.util';
import { packSystemFields } from '../utils/pack-system-fields.util';

import type { SyncRecordCreateEntityInterface } from '../entity/sync-record-create-entity.interface';
import type { SyncRecordEntityInterface } from '../entity/sync-record-entity.interface';

const KEY_QUERY_CHUNK_SIZE = 300;
const UPSERT_CHUNK_SIZE = 50;
const PACK_CHUNK_SIZE = 10;

const isKeyIn = (keys: readonly { readonly syncZone: string; readonly syncId: string }[]) =>
    sql`(${SyncRecordEntityTable.syncZone}, ${SyncRecordEntityTable.syncId}) IN (
        SELECT json_extract(value, '$.syncZone'), json_extract(value, '$.syncId') FROM json_each(${JSON.stringify(keys)}))`;

export class SyncRecordRepository extends Context.Service<SyncRecordRepository>()('@budgie/contracts/SyncRecordRepository', {
    make: Effect.succeed({
        find: (syncZone: string, syncId: string) =>
            Db.query(db => db.query.SyncRecordEntityTable.findFirst({ where: { syncZone, syncId } })),
        findByKeys: Effect.fn('SyncRecordRepository.findByKeys')(function* (
            keys: readonly { readonly syncZone: string; readonly syncId: string }[]
        ) {
            if (isEmptyArray(keys)) {
                return [];
            }

            const chunks = yield* Effect.forEach(Arr.chunksOf(keys, KEY_QUERY_CHUNK_SIZE), chunk =>
                Db.query(db =>
                    db
                        .select()
                        .from(SyncRecordEntityTable)
                        .where(
                            or(
                                ...chunk.map(({ syncZone, syncId }) =>
                                    and(eq(SyncRecordEntityTable.syncZone, syncZone), eq(SyncRecordEntityTable.syncId, syncId))
                                )
                            )
                        )
                )
            );

            return chunks.flat();
        }),
        findByRecordType: (recordType: string) => Db.query(db => db.query.SyncRecordEntityTable.findMany({ where: { recordType } })),
        findBySyncId: (syncId: string) => Db.query(db => db.query.SyncRecordEntityTable.findMany({ where: { syncId } })),
        upsert: (input: SyncRecordCreateEntityInterface) =>
            Db.query(db =>
                db
                    .insert(SyncRecordEntityTable)
                    .values(input)
                    .onConflictDoUpdate({
                        target: [SyncRecordEntityTable.syncZone, SyncRecordEntityTable.syncId],
                        set: {
                            recordType: input.recordType,
                            systemFields: input.systemFields ?? null,
                            payload: input.payload ?? null,
                            schemaVersion: input.schemaVersion ?? 1,
                            updatedAt: new Date()
                        }
                    })
            ),
        bulkUpsert: Effect.fn('SyncRecordRepository.bulkUpsert')(function* (inputs: readonly SyncRecordCreateEntityInterface[]) {
            if (!isNotEmptyArray(inputs)) {
                return;
            }

            const now = Math.floor((yield* Clock.currentTimeMillis) / 1000);
            yield* Effect.forEach(
                Arr.chunksOf(inputs, UPSERT_CHUNK_SIZE),
                chunk =>
                    Db.mutation(
                        { type: 'insert', tables: ['sync_record'] },
                        Db.query(db =>
                            db.$client.unsafe(
                                `INSERT INTO sync_record (sync_zone, sync_id, record_type, system_fields, payload, schema_version, updated_at)
                                SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]'), json_extract(value, '$[2]'), json_extract(value, '$[3]'),
                                    json_extract(value, '$[4]'), json_extract(value, '$[5]'), ?2 FROM json_each(?1) WHERE true
                                ON CONFLICT (sync_zone, sync_id) DO UPDATE SET record_type = excluded.record_type, system_fields = excluded.system_fields,
                                    payload = excluded.payload, schema_version = excluded.schema_version, updated_at = excluded.updated_at`,
                                [
                                    JSON.stringify(
                                        chunk.map(({ syncZone, syncId, recordType, systemFields, payload, schemaVersion }) => [
                                            syncZone,
                                            syncId,
                                            recordType,
                                            isDefined(systemFields) ? packSystemFields(systemFields) : null,
                                            payload ?? null,
                                            schemaVersion ?? 1
                                        ])
                                    ),
                                    now
                                ]
                            )
                        )
                    ),
                { discard: true }
            );
        }),
        invalidateForRestore: Db.query(db =>
            db
                .update(SyncRecordEntityTable)
                .set({
                    systemFields: null,
                    payload: sql`CASE WHEN sync_zone = ${HOUSEHOLD_SYNC_ZONE} AND record_type = ${SyncRecordTypeEnum.ACCOUNT}
                        AND json_valid(payload) AND json_type(payload, '$.encryptedFields') = 'object'
                        AND (json_extract(payload, '$.encryptedFields.ownerId') IS NOT NULL OR EXISTS (
                            SELECT 1 FROM sync_record personal WHERE personal.sync_zone = ${PERSONAL_SYNC_ZONE}
                                AND personal.sync_id = sync_record.sync_id AND personal.record_type = ${SyncRecordTypeEnum.ACCOUNT}))
                        THEN json_object('encryptedFields', json_object('ownerId', json_extract(payload, '$.encryptedFields.ownerId'))) END`,
                    updatedAt: new Date(0)
                })
                .where(ne(SyncRecordEntityTable.syncZone, MOVED_ENTRIES_SYNC_ZONE))
        ),
        deferAccountDeletions: (keys: Parameters<typeof isKeyIn>[0]) =>
            Db.mutation(
                { type: 'insert', tables: ['sync_record'] },
                Db.query(db =>
                    db.$client.unsafe(
                        `INSERT INTO sync_record (sync_zone, sync_id, record_type, updated_at)
                        SELECT json_extract(value, '$.syncZone'), json_extract(value, '$.syncId'), ?, 0 FROM json_each(?) WHERE true
                        ON CONFLICT (sync_zone, sync_id) DO UPDATE SET record_type = excluded.record_type, system_fields = NULL, updated_at = 0`,
                        [SyncRecordTypeEnum.ACCOUNT, JSON.stringify(keys)]
                    )
                )
            ),
        packStoredChunk: Effect.fn('SyncRecordRepository.packStoredChunk')(function* (afterRowId: number) {
            const rows = yield* Db.unsafeRead<{ readonly rowId: number; readonly systemFields: string }>(
                `SELECT rowid AS rowId, system_fields AS systemFields FROM sync_record
                WHERE rowid > ? AND system_fields GLOB '${ARCHIVED_SYSTEM_FIELDS_PREFIX}*' ORDER BY rowid LIMIT ${PACK_CHUNK_SIZE}`,
                [afterRowId]
            );

            if (!isNotEmptyArray(rows)) {
                return null;
            }

            yield* Db.transaction(
                Effect.forEach(
                    rows,
                    ({ rowId, systemFields }) =>
                        Db.query(db =>
                            db.$client.unsafe('UPDATE sync_record SET system_fields = ? WHERE rowid = ? AND system_fields = ?', [
                                packSystemFields(systemFields),
                                rowId,
                                systemFields
                            ])
                        ),
                    { discard: true }
                )
            );

            return rows[rows.length - 1].rowId;
        }),
        findUnconfirmed: Db.unsafeRead<Pick<SyncRecordEntityInterface, 'syncZone' | 'syncId' | 'recordType'>>(
            `SELECT sync_zone AS syncZone, sync_id AS syncId, record_type AS recordType FROM sync_record
                    WHERE updated_at = 0
                    AND NOT EXISTS (SELECT 1 FROM sync_pending WHERE sync_pending.sync_zone = sync_record.sync_zone AND sync_pending.sync_id = sync_record.sync_id)`
        ),
        markDeleted: Effect.fn('SyncRecordRepository.markDeleted')(function* (
            keys: readonly { readonly syncZone: string; readonly syncId: string }[]
        ) {
            const transactionTypes: string[] = [SyncRecordTypeEnum.TRANSACTION, SyncRecordTypeEnum.TRANSACTION_LEG];

            yield* Db.query(db =>
                db
                    .delete(SyncRecordEntityTable)
                    .where(and(isKeyIn(keys), inArray(sql`+${SyncRecordEntityTable.recordType}`, transactionTypes)))
            );
            yield* Db.query(db =>
                db
                    .update(SyncRecordEntityTable)
                    .set({ recordType: SYNC_DELETED_RECORD_TYPE, systemFields: null, payload: null })
                    .where(isKeyIn(keys))
            );
        }),
        keepEntriesOf: (transactionLocalId: number, mergeNames: readonly string[]) =>
            Db.mutation(
                { type: 'update', tables: ['sync_record'] },
                Db.query(db =>
                    db.$client.unsafe<{ readonly kept: number }>(
                        `UPDATE sync_record AS r SET payload = json_set(r.payload, '$.encryptedFields.entries', base.entries)
                    FROM (SELECT sync_zone, sync_id, '' || json_group_array(json(entry)) AS entries FROM (
                        SELECT t.sync_zone, t.sync_id, json_remove(copy.value, '$.originalTransactionSyncId') AS entry
                        FROM transactions t, sync_record home, json_each(json_extract(home.payload, '$.encryptedFields.entries')) copy
                        WHERE t.id = ?1 AND home.sync_id IN (SELECT value FROM json_each(?2))
                            AND json_extract(copy.value, '$.originalTransactionSyncId') = t.sync_id
                        GROUP BY json_extract(copy.value, '$.syncId'))) base
                    WHERE r.sync_zone = base.sync_zone AND r.sync_id = base.sync_id
                        AND json_extract(r.payload, '$.encryptedFields.consolidationParentTransactionSyncId') IN (SELECT value FROM json_each(?2))
                    RETURNING 1 AS kept`,
                        [transactionLocalId, JSON.stringify(mergeNames)]
                    )
                )
            ),
        keepDeletedHalf: (syncZone: string, linkId: string) =>
            Db.mutation(
                { type: 'update', tables: ['sync_record'] },
                Db.query(db =>
                    db.$client.unsafe(
                        `UPDATE sync_record AS home SET payload = json_set(home.payload, '$.encryptedFields.${SYNC_DELETED_HALF_FIELD}', half.payload)
                    FROM sync_record half
                    WHERE half.sync_zone = ?1 AND half.sync_id = ?2 AND half.record_type = '${SyncRecordTypeEnum.TRANSACTION_LEG}'
                        AND home.record_type = '${SyncRecordTypeEnum.TRANSACTION}' AND ${buildSyncLinkIdSql('home.payload')} = ?2`,
                        [syncZone, linkId]
                    )
                )
            ),
        remove: (syncZone: string, syncId: string) =>
            Db.query(db =>
                db
                    .delete(SyncRecordEntityTable)
                    .where(and(eq(SyncRecordEntityTable.syncZone, syncZone), eq(SyncRecordEntityTable.syncId, syncId)))
            )
    })
}) {
    static readonly layer = Layer.effect(SyncRecordRepository, SyncRecordRepository.make);
}
