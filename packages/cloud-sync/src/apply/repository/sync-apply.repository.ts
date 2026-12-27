import {
    Db,
    HOUSEHOLD_SYNC_ZONE,
    InstrumentEntityTable,
    PERSONAL_SYNC_ZONE,
    SYNC_DELETED_RECORD_TYPE,
    SyncOutboxEntityTable,
    SyncPendingEntityTable,
    SyncRecordEntityTable,
    SyncRecordTypeEnum
} from '@budgie/contracts';
import { and, between, eq, inArray, like, ne, sql } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined, isEmptyArray, isNotEmptyArray } from '@rnw-community/shared';

import { SYNC_NATURAL_KEY_PROPERTIES } from '../../mapping/constant/sync-natural-key-properties.constant';
import { SYNC_ANY_ZONE_SQL } from '../constant/sync-any-zone-sql.constant';
import { SYNC_AWAITED_MISSING_RECORD_TYPE } from '../constant/sync-awaited.constant';
import { SYNC_SCHEMA_PAUSED_MISSING_RECORD_TYPE } from '../constant/sync-schema-paused.constant';
import { SYNC_TABLE_DESCRIPTORS } from '../constant/sync-table-descriptors.constant';

import type { SYNC_INSTRUMENT_DEFINITION_SCHEMA } from '../../mapping/constant/sync-instrument-definition-schema.constant';
import type { SyncFamilyRecordInterface } from '../interface/sync-family-record.interface';
import type { SyncLocalIdInterface } from '../interface/sync-local-id.interface';
import type { SyncLocalRowInterface } from '../interface/sync-local-row.interface';
import type { SyncPausedZoneInterface } from '../interface/sync-paused-zone.interface';
import type { SyncCellType } from '../type/sync-cell.type';
import type { SyncPendingCreateEntityInterface } from '@budgie/contracts';
import type { SQL } from 'drizzle-orm';

const SAVEPOINT = 'sync_apply_unit';
const IS_FAMILY_TYPE = `record_type IN ('${SyncRecordTypeEnum.TRANSACTION}', '${SyncRecordTypeEnum.TRANSACTION_LEG}')`;
const SYNC_ZONES = [PERSONAL_SYNC_ZONE, HOUSEHOLD_SYNC_ZONE];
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
const IS_MOVE_GONE = `EXISTS (SELECT 1 FROM sync_record gone WHERE gone.sync_id = sync_pending.sync_id
    AND gone.record_type = '${SYNC_DELETED_RECORD_TYPE}' AND gone.sync_zone = ${MOVED_TO})`;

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

export class SyncApplyRepository extends Context.Service<SyncApplyRepository>()('@budgie/cloud-sync/SyncApplyRepository', {
    make: Effect.succeed({
        hasEntryInZone: (transactionId: number, zone: string) =>
            Db.unsafeRead<{ readonly id: number }>(
                'SELECT e.id FROM transaction_entries e INNER JOIN accounts a ON a.id = e.account_id WHERE e.transaction_id = ? AND a.sync_zone = ? LIMIT 1',
                [transactionId, zone]
            ).pipe(Effect.map(isNotEmptyArray)),
        isAccountInZone: (accountLocalId: number, zone: string) =>
            Db.unsafeRead<{ readonly id: number }>(
                'SELECT rowid AS id FROM accounts WHERE rowid = ? AND sync_zone = ? AND deleted_at IS NULL LIMIT 1',
                [accountLocalId, zone]
            ).pipe(Effect.map(isNotEmptyArray)),
        findRow: (tableName: string, syncZone: string, syncId: string) =>
            Db.unsafeRead<SyncLocalRowInterface>(
                `SELECT rowid AS localRowId, * FROM "${tableName}" WHERE sync_zone = ? AND sync_id = ? LIMIT 1`,
                [syncZone, syncId]
            ).pipe(Effect.map(rows => rows.at(0) ?? null)),
        findChildren: (tableName: string, parentColumn: string, parentLocalId: number) =>
            Db.unsafeRead<SyncLocalRowInterface>(`SELECT rowid AS localRowId, * FROM "${tableName}" WHERE "${parentColumn}" = ?`, [
                parentLocalId
            ]),
        findLocalId: (tableName: string, preferredZone: string, syncId: string) =>
            Db.unsafeRead<SyncLocalIdInterface>(`SELECT rowid AS localId FROM "${tableName}" WHERE sync_zone = ? AND sync_id = ? LIMIT 1`, [
                preferredZone,
                syncId
            ]).pipe(
                Effect.flatMap(rows =>
                    isNotEmptyArray(rows)
                        ? Effect.succeed(rows[0].localId)
                        : Db.unsafeRead<SyncLocalIdInterface>(
                              `SELECT rowid AS localId FROM "${tableName}" WHERE sync_id = ? ORDER BY rowid LIMIT 1`,
                              [syncId]
                          ).pipe(Effect.map(fallbackRows => fallbackRows.at(0)?.localId ?? null))
                )
            ),
        findLocalIdsBySyncIds: (tableName: string, syncIds: readonly string[]) =>
            Db.unsafeRead<{ readonly localId: number; readonly syncZone: string; readonly syncId: string }>(
                `SELECT rowid AS localId, sync_zone AS syncZone, sync_id AS syncId FROM "${tableName}" WHERE sync_id IN (SELECT value FROM json_each(?)) ORDER BY rowid`,
                [JSON.stringify(syncIds)]
            ),
        findInstrumentIdsByCodes: (codes: readonly string[]) =>
            Db.unsafeRead<{ readonly localId: number; readonly code: string }>(
                `SELECT id AS localId, code FROM instruments WHERE code IN (SELECT value FROM json_each(?))`,
                [JSON.stringify(codes)]
            ),
        findNaturalKeyIds: (tableName: string, keyColumn: string, keys: readonly string[]) =>
            Db.unsafeRead<{ readonly localId: number; readonly key: string }>(
                `SELECT rowid AS localId, "${keyColumn}" AS key FROM "${tableName}" WHERE "${keyColumn}" IN (SELECT value FROM json_each(?)) ORDER BY rowid`,
                [JSON.stringify(keys)]
            ),
        resolveInstrument: Effect.fn('SyncApplyRepository.resolveInstrument')(function* (
            code: string,
            definition: typeof SYNC_INSTRUMENT_DEFINITION_SCHEMA.Type | undefined
        ) {
            const existing = yield* Db.query(db => db.query.InstrumentEntityTable.findFirst({ where: { code } }));
            if (isDefined(existing) || !isDefined(definition) || definition.code !== code) {
                return existing?.id ?? null;
            }
            const { quoteInstrumentCode } = definition;
            const quote = isDefined(quoteInstrumentCode)
                ? yield* Db.query(db => db.query.InstrumentEntityTable.findFirst({ where: { code: quoteInstrumentCode } }))
                : null;
            if (isDefined(definition.quoteInstrumentCode) && !isDefined(quote)) {
                return null;
            }
            const [created] = yield* Db.query(db =>
                db
                    .insert(InstrumentEntityTable)
                    .values({
                        code,
                        type: definition.type,
                        name: definition.name,
                        symbol: definition.symbol,
                        priceProvider: definition.priceProvider,
                        providerInstrumentId: definition.providerInstrumentId,
                        quoteInstrumentId: quote?.id ?? null
                    })
                    .returning({ id: InstrumentEntityTable.id })
            );

            return created.id;
        }),
        findNaturalKeyId: (tableName: string, keyColumn: string, key: string) =>
            Db.unsafeRead<SyncLocalIdInterface>(
                `SELECT rowid AS localId FROM "${tableName}" WHERE "${keyColumn}" = ? ORDER BY rowid LIMIT 1`,
                [key]
            ).pipe(Effect.map(rows => rows.at(0)?.localId ?? null)),
        insertRow: (tableName: string, columns: Readonly<Record<string, SyncCellType>>) => {
            const names = Object.keys(columns);

            return Db.mutation(
                { type: 'insert', tables: [tableName] },
                Db.query(db =>
                    db.$client.unsafe<SyncLocalIdInterface>(
                        `INSERT INTO "${tableName}" (${names.map(name => `"${name}"`).join(', ')}) VALUES (${names.map(() => '?').join(', ')}) RETURNING rowid AS localId`,
                        names.map(name => columns[name])
                    )
                )
            ).pipe(Effect.map(rows => rows[0].localId));
        },
        updateRow: (tableName: string, localId: number, columns: Readonly<Record<string, SyncCellType>>) => {
            const names = Object.keys(columns);

            return isEmptyArray(names)
                ? Effect.void
                : Db.mutation(
                      { type: 'update', tables: [tableName] },
                      Db.query(db =>
                          db.$client.unsafe(`UPDATE "${tableName}" SET ${names.map(name => `"${name}" = ?`).join(', ')} WHERE rowid = ?`, [
                              ...names.map(name => columns[name]),
                              localId
                          ])
                      )
                  );
        },
        deleteRow: (tableName: string, localId: number) =>
            Db.mutation(
                { type: 'delete', tables: [tableName] },
                Db.query(db => db.$client.unsafe(`DELETE FROM "${tableName}" WHERE rowid = ?`, [localId]))
            ),
        refreshSearchTitle: (tableName: string, localId: number) =>
            Db.mutation(
                { type: 'update', tables: [tableName] },
                Db.query(db => db.$client.unsafe(`UPDATE "${tableName}" SET title_search = lower(title) WHERE rowid = ?`, [localId]))
            ),
        findTransactionAccounts: (transactionLocalIds: readonly number[]) =>
            Db.unsafeRead<{ readonly syncId: string; readonly accountId: number | null }>(
                `SELECT t.sync_id AS syncId, e.account_id AS accountId FROM transactions t
                        LEFT JOIN transaction_entries e ON e.transaction_id = t.id WHERE t.id IN (SELECT value FROM json_each(?))`,
                [JSON.stringify(transactionLocalIds)]
            ),
        findFamilyRecords: (linkId: string) => {
            const isInFamily = `${IS_FAMILY_TYPE} AND (payload LIKE ?1 OR (${SYNC_ANY_ZONE_SQL} AND sync_id = ?2))`;

            return Db.unsafeRead<SyncFamilyRecordInterface>(
                `SELECT sync_zone AS syncZone, sync_id AS syncId, payload, system_fields AS systemFields, 0 AS isPending
                    FROM sync_record WHERE ${isInFamily}
                    UNION ALL
                    SELECT sync_zone, sync_id, payload, system_fields, 1
                    FROM sync_pending WHERE ${isInFamily} AND missing_record_type <> ?3`,
                [`%"linkId":"${linkId}"%`, linkId, SYNC_SCHEMA_PAUSED_MISSING_RECORD_TYPE]
            );
        },
        findOutbox: (syncZone: string, syncId: string) =>
            Db.query(db => db.query.SyncOutboxEntityTable.findFirst({ where: { syncZone, syncId } })),
        removeOutbox: (syncZone: string, syncId: string) =>
            Db.query(db =>
                db
                    .delete(SyncOutboxEntityTable)
                    .where(and(eq(SyncOutboxEntityTable.syncZone, syncZone), eq(SyncOutboxEntityTable.syncId, syncId)))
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
                    sql`${SyncPendingEntityTable.missingSyncId} IN (SELECT value FROM json_each(${JSON.stringify(missingSyncIds)}))`,
                    ne(SyncPendingEntityTable.missingRecordType, SYNC_SCHEMA_PAUSED_MISSING_RECORD_TYPE)
                ),
                limit
            ),
        findSchemaPaused: findPendingPage(eq(SyncPendingEntityTable.missingRecordType, SYNC_SCHEMA_PAUSED_MISSING_RECORD_TYPE)),
        findLastPendingId: Db.unsafeRead<{ readonly id: number | null }>('SELECT MAX(id) AS id FROM sync_pending').pipe(
            Effect.map(rows => rows[0].id ?? 0)
        ),
        findResolvablePending: (afterId: number, lastId: number, limit: number) =>
            findPendingPage(sql.raw(`(${IS_MISSING_ROW_PRESENT}) AND NOT ${IS_MOVE_GONE}`), limit, afterId, lastId),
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
        findTransactionsOfEntries: (entrySyncIds: readonly string[]) =>
            Db.unsafeRead<{ readonly syncId: string }>(
                `SELECT DISTINCT t.sync_id AS syncId FROM json_each(?) ids INNER JOIN transaction_entries e ON e.${SYNC_ANY_ZONE_SQL} AND e.sync_id = ids.value
                    INNER JOIN transactions t ON t.id IN (e.transaction_id, e.original_transaction_id)`,
                [JSON.stringify(entrySyncIds)]
            ).pipe(Effect.map(rows => rows.map(({ syncId }) => syncId))),
        hasSplitLeg: (linkId: string) =>
            Db.unsafeRead<{ readonly found: number }>(
                `SELECT 1 AS found FROM sync_record WHERE sync_id = ? AND record_type = ?
                    UNION ALL SELECT 1 FROM sync_pending WHERE sync_zone IN (?, ?) AND sync_id = ? AND record_type = ?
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
                    GROUP BY sync_zone HAVING MAX(json_extract(payload, '$.schemaVersion')) > ? ORDER BY sync_zone`,
                [SYNC_SCHEMA_PAUSED_MISSING_RECORD_TYPE, supportedVersion]
            ),
        savepoint: Db.query(db => db.$client.unsafe(`SAVEPOINT ${SAVEPOINT}`)),
        releaseSavepoint: Db.query(db => db.$client.unsafe(`RELEASE ${SAVEPOINT}`)),
        rollbackSavepoint: Db.query(db => db.$client.unsafe(`ROLLBACK TO ${SAVEPOINT}`)).pipe(
            Effect.andThen(Db.query(db => db.$client.unsafe(`RELEASE ${SAVEPOINT}`)))
        )
    })
}) {
    static readonly layer = Layer.effect(SyncApplyRepository, SyncApplyRepository.make);
}
