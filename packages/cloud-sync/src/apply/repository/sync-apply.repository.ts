import { SyncRecordTypeEnum, InstrumentEntityTable, Db, SyncOutboxEntityTable, SyncPendingEntityTable } from '@budgie/contracts';
import { and, eq, inArray, ne, sql } from 'drizzle-orm';
import * as Arr from 'effect/Array';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined, isEmptyArray, isNotEmptyArray } from '@rnw-community/shared';

import { SYNC_SCHEMA_PAUSED_MISSING_RECORD_TYPE } from '../constant/sync-schema-paused.constant';

import type { SYNC_INSTRUMENT_DEFINITION_SCHEMA } from '../../mapping/constant/sync-instrument-definition-schema.constant';
import type { SyncFamilyRecordInterface } from '../interface/sync-family-record.interface';
import type { SyncLocalIdInterface } from '../interface/sync-local-id.interface';
import type { SyncLocalRowInterface } from '../interface/sync-local-row.interface';
import type { SyncPausedZoneInterface } from '../interface/sync-paused-zone.interface';
import type { SyncCellType } from '../type/sync-cell.type';
import type { DbError, SyncPendingCreateEntityInterface } from '@budgie/contracts';
import type { SQL } from 'drizzle-orm';

const SAVEPOINT = 'sync_apply_unit';
const CHUNK_SIZE = 500;
const NESTED_BATCHES_DEPTH = 2;

const readInChunks = Effect.fnUntraced(function* <T>(
    items: readonly string[],
    runChunk: (chunk: readonly string[], placeholders: string) => Effect.Effect<readonly T[], DbError, Db>
) {
    if (isEmptyArray(items)) {
        return [];
    }

    const chunks = yield* Effect.forEach(Arr.chunksOf(items, CHUNK_SIZE), chunk => runChunk(chunk, chunk.map(() => '?').join(', ')));

    return chunks.flat();
});

const removePendingByCondition = (condition: SQL | undefined) => Db.query(db => db.delete(SyncPendingEntityTable).where(condition));

const forEachPendingKeyChunk = <A, E, R>(
    keys: readonly { readonly syncZone: string; readonly syncId: string }[],
    runChunk: (condition: SQL | undefined) => Effect.Effect<A, E, R>
) =>
    Effect.forEach(Object.entries(Arr.groupBy(keys, ({ syncZone }) => syncZone)), ([syncZone, zoneKeys]) =>
        Effect.forEach(
            Arr.chunksOf(
                zoneKeys.map(({ syncId }) => syncId),
                CHUNK_SIZE
            ),
            chunk => runChunk(and(eq(SyncPendingEntityTable.syncZone, syncZone), inArray(SyncPendingEntityTable.syncId, chunk)))
        )
    );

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
            readInChunks(syncIds, (chunk, placeholders) =>
                Db.unsafeRead<{ readonly localId: number; readonly syncZone: string; readonly syncId: string }>(
                    `SELECT rowid AS localId, sync_zone AS syncZone, sync_id AS syncId FROM "${tableName}" WHERE sync_id IN (${placeholders}) ORDER BY rowid`,
                    chunk
                )
            ),
        findInstrumentIdsByCodes: (codes: readonly string[]) =>
            readInChunks(codes, (chunk, placeholders) =>
                Db.unsafeRead<{ readonly localId: number; readonly code: string }>(
                    `SELECT id AS localId, code FROM instruments WHERE code IN (${placeholders})`,
                    chunk
                )
            ),
        findNaturalKeyIds: (tableName: string, keyColumn: string, keys: readonly string[]) =>
            readInChunks(keys, (chunk, placeholders) =>
                Db.unsafeRead<{ readonly localId: number; readonly key: string }>(
                    `SELECT rowid AS localId, "${keyColumn}" AS key FROM "${tableName}" WHERE "${keyColumn}" IN (${placeholders}) ORDER BY rowid`,
                    chunk
                )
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
        findEntryAccountIds: (transactionLocalId: number) =>
            Db.unsafeRead<{ readonly accountId: number }>(
                `SELECT DISTINCT account_id AS accountId FROM transaction_entries WHERE transaction_id = ?`,
                [transactionLocalId]
            ).pipe(Effect.map(rows => rows.map(({ accountId }) => accountId))),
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
                      Effect.map(batches => batches.flat(NESTED_BATCHES_DEPTH))
                  ),
        findPendingWaitingFor: (missingSyncIds: readonly string[]) =>
            isEmptyArray(missingSyncIds)
                ? Effect.succeed([])
                : Db.query(db =>
                      db
                          .select()
                          .from(SyncPendingEntityTable)
                          .where(
                              and(
                                  inArray(SyncPendingEntityTable.missingSyncId, [...missingSyncIds]),
                                  ne(SyncPendingEntityTable.missingRecordType, SYNC_SCHEMA_PAUSED_MISSING_RECORD_TYPE)
                              )
                          )
                          .orderBy(SyncPendingEntityTable.id)
                  ),
        findSchemaPaused: Db.query(db =>
            db
                .select()
                .from(SyncPendingEntityTable)
                .where(eq(SyncPendingEntityTable.missingRecordType, SYNC_SCHEMA_PAUSED_MISSING_RECORD_TYPE))
                .orderBy(SyncPendingEntityTable.id)
        ),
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
