import {
    Db,
    HOUSEHOLD_SYNC_ZONE,
    InstrumentEntityTable,
    PERSONAL_SYNC_ZONE,
    SyncOutboxEntityTable,
    SyncRecordTypeEnum
} from '@budgie/contracts';
import { and, eq } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined, isEmptyArray, isNotEmptyArray } from '@rnw-community/shared';

import { SYNC_ANY_ZONE_SQL } from '../constant/sync-any-zone-sql.constant';
import { SYNC_SCHEMA_PAUSED_MISSING_RECORD_TYPE } from '../constant/sync-schema-paused.constant';

import type { SYNC_INSTRUMENT_DEFINITION_SCHEMA } from '../../mapping/constant/sync-instrument-definition-schema.constant';
import type { SyncFamilyRecordInterface } from '../interface/sync-family-record.interface';
import type { SyncLocalIdInterface } from '../interface/sync-local-id.interface';
import type { SyncLocalRowInterface } from '../interface/sync-local-row.interface';
import type { SyncCellType } from '../type/sync-cell.type';

const SAVEPOINT = 'sync_apply_unit';
const IS_FAMILY_TYPE = `record_type IN ('${SyncRecordTypeEnum.TRANSACTION}', '${SyncRecordTypeEnum.TRANSACTION_LEG}')`;
const SYNC_ZONES = [PERSONAL_SYNC_ZONE, HOUSEHOLD_SYNC_ZONE];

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
        findCopyId: (tableName: string, localId: number) =>
            Db.unsafeRead<SyncLocalIdInterface>(
                `SELECT copy.rowid AS localId FROM "${tableName}" source INNER JOIN "${tableName}" copy ON copy.sync_zone <> source.sync_zone
                    AND (copy.sync_id = source.sync_id OR (copy.title = source.title AND copy.created_at = source.created_at))
                    WHERE source.rowid = ?`,
                [localId]
            ).pipe(Effect.map(rows => (rows.length === 1 ? rows[0].localId : null))),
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
        savepoint: Db.query(db => db.$client.unsafe(`SAVEPOINT ${SAVEPOINT}`)),
        releaseSavepoint: Db.query(db => db.$client.unsafe(`RELEASE ${SAVEPOINT}`)),
        rollbackSavepoint: Db.query(db => db.$client.unsafe(`ROLLBACK TO ${SAVEPOINT}`)).pipe(
            Effect.andThen(Db.query(db => db.$client.unsafe(`RELEASE ${SAVEPOINT}`)))
        )
    })
}) {
    static readonly layer = Layer.effect(SyncApplyRepository, SyncApplyRepository.make);
}
