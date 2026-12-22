import { InstrumentEntityTable, Db, SyncOutboxEntityTable } from '@budgie/contracts';
import { and, eq } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined, isEmptyArray, isNotEmptyArray } from '@rnw-community/shared';

import { readInChunks } from '../utils/read-in-chunks.util';

import type { SYNC_INSTRUMENT_DEFINITION_SCHEMA } from '../../mapping/constant/sync-instrument-definition-schema.constant';
import type { SyncLocalIdInterface } from '../interface/sync-local-id.interface';
import type { SyncLocalRowInterface } from '../interface/sync-local-row.interface';
import type { SyncCellType } from '../type/sync-cell.type';

const SAVEPOINT = 'sync_apply_unit';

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
        findOutbox: (syncZone: string, syncId: string) =>
            Db.query(db => db.query.SyncOutboxEntityTable.findFirst({ where: { syncZone, syncId } })),
        removeOutbox: (syncZone: string, syncId: string) =>
            Db.query(db =>
                db
                    .delete(SyncOutboxEntityTable)
                    .where(and(eq(SyncOutboxEntityTable.syncZone, syncZone), eq(SyncOutboxEntityTable.syncId, syncId)))
            ),
        findTransactionAccounts: (transactionLocalIds: readonly number[]) =>
            readInChunks(transactionLocalIds, (chunk, placeholders) =>
                Db.unsafeRead<{ readonly syncId: string; readonly accountId: number | null }>(
                    `SELECT t.sync_id AS syncId, e.account_id AS accountId FROM transactions t
                        LEFT JOIN transaction_entries e ON e.transaction_id = t.id WHERE t.id IN (${placeholders})`,
                    chunk
                )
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
