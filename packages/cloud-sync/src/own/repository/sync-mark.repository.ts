import { Db, PERSONAL_SYNC_ZONE, SyncDocStoreEnum, SyncOutboxEntityTable, SyncRecordTypeEnum } from '@budgie/contracts';
import { and, eq, sql } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isNotEmptyArray } from '@rnw-community/shared';

import { SYNC_RECORD_DEFINITIONS } from '../../mapping/constant/sync-record-definitions.constant';
import { SYNC_RECORD_ORDER } from '../constant/sync-record-order.constant';

export class SyncMarkRepository extends Context.Service<SyncMarkRepository>()('@budgie/cloud-sync/SyncMarkRepository', {
    make: Effect.sync(() => {
        const change = (statement: string, ...parameters: readonly string[]) =>
            Db.mutation(
                { type: 'update', tables: ['sync_outbox'] },
                Db.query(db => db.$client.unsafe(statement, [...parameters])).pipe(Effect.asVoid)
            );

        const selectUnknown = SYNC_RECORD_ORDER.map(
            recordType => `SELECT '${recordType}' AS recordType, sync_id AS syncId FROM ${SYNC_RECORD_DEFINITIONS[recordType].parent.tableName}
                WHERE sync_zone = '${PERSONAL_SYNC_ZONE}' AND sync_id NOT IN (SELECT sync_id FROM sync_record WHERE sync_zone = '${SyncDocStoreEnum.OWN}')`
        ).join(' UNION ALL ');

        const findMarks = (isLabel: boolean, limit: number) =>
            Effect.map(
                Db.unsafeRead<{ readonly syncId: string }>(
                    `SELECT mark.sync_id AS syncId FROM sync_outbox mark
                    LEFT JOIN sync_record own ON own.sync_zone = ?2 AND own.sync_id = mark.sync_id
                    WHERE mark.sync_zone = ?1 AND COALESCE(own.record_type IN (?3, ?4), 0) = ?5 ORDER BY mark.sync_id LIMIT ?6`,
                    [
                        SyncDocStoreEnum.FAMILY,
                        SyncDocStoreEnum.OWN,
                        SyncRecordTypeEnum.CATEGORY,
                        SyncRecordTypeEnum.TAG,
                        Number(isLabel),
                        limit
                    ]
                ),
                rows => rows.map(({ syncId }) => syncId)
            );

        return {
            findUnknownIds: Effect.map(
                Db.unsafeRead<{ readonly syncId: string }>(
                    `SELECT syncId FROM (${selectUnknown}) WHERE syncId NOT IN (SELECT sync_id FROM categories WHERE is_default OR is_system_category)`
                ),
                rows => rows.map(({ syncId }) => syncId)
            ),
            markUnknown: change(
                `INSERT INTO sync_outbox (record_type, sync_zone, sync_id) SELECT recordType, '${PERSONAL_SYNC_ZONE}', syncId
                FROM (${selectUnknown}) WHERE true ON CONFLICT (sync_zone, sync_id) DO NOTHING`
            ),
            findChanged: (recordType: SyncRecordTypeEnum, afterId: number, limit: number) =>
                Db.query(db =>
                    db.query.SyncOutboxEntityTable.findMany({
                        columns: { id: true, syncId: true },
                        where: { syncZone: PERSONAL_SYNC_ZONE, recordType, id: { gt: afterId } },
                        orderBy: { id: 'asc' },
                        limit
                    })
                ),
            findChanges: (syncIds: readonly string[]) =>
                Db.query(db =>
                    db
                        .select()
                        .from(SyncOutboxEntityTable)
                        .where(
                            and(
                                eq(SyncOutboxEntityTable.syncZone, PERSONAL_SYNC_ZONE),
                                sql`${SyncOutboxEntityTable.syncId} IN (SELECT value FROM json_each(${JSON.stringify(syncIds)}))`
                            )
                        )
                ),
            markUnreadable: (recordType: string, syncIds: readonly string[]) =>
                change(
                    `INSERT INTO sync_outbox (record_type, sync_zone, sync_id, changed_columns)
                    SELECT ?1, '${PERSONAL_SYNC_ZONE}', value, '["sync_id"]' FROM json_each(?2)
                    WHERE true ON CONFLICT (sync_zone, sync_id) DO NOTHING`,
                    recordType,
                    JSON.stringify(syncIds)
                ),
            forgetChanges: (syncZone: string, syncIds: readonly string[]) =>
                change(
                    'DELETE FROM sync_outbox WHERE sync_zone = ? AND sync_id IN (SELECT value FROM json_each(?))',
                    syncZone,
                    JSON.stringify(syncIds)
                ),
            markCopies: (syncIds: readonly string[]) =>
                change(
                    `INSERT INTO sync_outbox (record_type, sync_zone, sync_id) SELECT 'Copy', ?1, value FROM json_each(?2)
                    WHERE EXISTS (SELECT 1 FROM sync_record WHERE sync_zone = ?1) ON CONFLICT (sync_zone, sync_id) DO NOTHING`,
                    SyncDocStoreEnum.FAMILY,
                    JSON.stringify(syncIds)
                ),
            markAllCopies: change(
                `INSERT INTO sync_outbox (record_type, sync_zone, sync_id) SELECT 'Copy', ?1, sync_id FROM sync_record
                WHERE sync_zone = ?2 AND EXISTS (SELECT 1 FROM sync_record WHERE sync_zone = ?1) ON CONFLICT (sync_zone, sync_id) DO NOTHING`,
                SyncDocStoreEnum.FAMILY,
                SyncDocStoreEnum.OWN
            ),
            findMarkedCopies: (limit: number) =>
                Effect.filterOrElse(findMarks(false, limit), isNotEmptyArray, () => findMarks(true, limit)),
            forgetCopyMarks: change('DELETE FROM sync_outbox WHERE sync_zone = ?', SyncDocStoreEnum.FAMILY)
        };
    })
}) {
    static readonly layer = Layer.effect(SyncMarkRepository, SyncMarkRepository.make);
}
