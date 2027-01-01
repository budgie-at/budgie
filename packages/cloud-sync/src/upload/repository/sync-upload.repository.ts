import {
    AccountEntityTable,
    BudgetEntityTable,
    buildHouseholdOwnershipSql,
    CURRENT_CLOUD_USER_SQL,
    Db,
    HOUSEHOLD_SYNC_ZONE,
    InstrumentEntityTable,
    SyncRecordEntityTable,
    SyncRecordTypeEnum
} from '@budgie/contracts';
import { and, eq, getTableColumns, inArray, isNotNull, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import * as Arr from 'effect/Array';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isEmptyArray, isString } from '@rnw-community/shared';

import { SYNC_WAITING_MERGES_SQL } from '../../apply/constant/sync-waiting-merges-sql.constant';
import { SYNC_NATURAL_KEY_PROPERTIES } from '../../mapping/constant/sync-natural-key-properties.constant';
import { SyncReferenceKindEnum } from '../../mapping/enum/sync-reference-kind.enum';

import type { SyncRowInputType } from '../../mapping/type/sync-row-input.type';
import type { SyncReferenceIdentityRowInterface } from '../interface/sync-reference-identity-row.interface';
import type { DbError } from '@budgie/contracts';
import type { SQLiteColumn, SQLiteTable } from 'drizzle-orm/sqlite-core';

export class SyncUploadRepository extends Context.Service<SyncUploadRepository>()('@budgie/cloud-sync/SyncUploadRepository', {
    make: Effect.sync(() => {
        const chunkSize = 500;

        const isIn = (column: SQLiteColumn, values: readonly (number | string)[]) =>
            sql`${column} IN (SELECT value FROM json_each(${JSON.stringify(values)}))`;

        const queryChunks = Effect.fnUntraced(function* <TItem, TRow>(
            items: readonly TItem[],
            runChunk: (chunk: TItem[]) => Effect.Effect<readonly TRow[], DbError, Db>
        ) {
            if (isEmptyArray(items)) {
                const empty: readonly TRow[] = [];

                return empty;
            }

            const chunks = yield* Effect.forEach(Arr.chunksOf([...new Set(items)], chunkSize), runChunk);

            return chunks.flat();
        });

        return {
            findParentsByIdentities: Effect.fn('SyncUploadRepository.findParentsByIdentities')(function* (
                table: SQLiteTable,
                syncZones: readonly string[],
                syncIds: readonly string[]
            ) {
                if (isEmptyArray(syncZones)) {
                    const empty: readonly SyncRowInputType[] = [];

                    return empty;
                }

                const columns = getTableColumns(table);
                const uniqueZones = [...new Set(syncZones)];
                const rows: readonly SyncRowInputType[] = yield* queryChunks(syncIds, chunk =>
                    Db.query(db =>
                        db
                            .select()
                            .from(table)
                            .where(and(inArray(columns['syncZone'], uniqueZones), isIn(columns['syncId'], chunk)))
                    )
                );

                return rows;
            }),
            findChildrenByParentIds: Effect.fn('SyncUploadRepository.findChildrenByParentIds')(function* (
                table: SQLiteTable,
                linkProperty: string,
                parentIds: readonly number[]
            ) {
                const linkColumn = getTableColumns(table)[linkProperty];
                const rows: readonly SyncRowInputType[] = yield* queryChunks(parentIds, chunk =>
                    Db.query(db => db.select().from(table).where(isIn(linkColumn, chunk)))
                );

                return rows;
            }),
            findHouseholdOwnerIds: Effect.fn('SyncUploadRepository.findHouseholdOwnerIds')(function* (
                recordType: SyncRecordTypeEnum.ACCOUNT | SyncRecordTypeEnum.BUDGET,
                syncIds: readonly string[]
            ) {
                const table = recordType === SyncRecordTypeEnum.ACCOUNT ? AccountEntityTable : BudgetEntityTable;
                const rows = yield* queryChunks(syncIds, chunk =>
                    Db.query(db =>
                        db
                            .select({
                                syncId: table.syncId,
                                ownerId: sql<
                                    string | null
                                >`CASE WHEN ${buildHouseholdOwnershipSql(recordType)} THEN ${CURRENT_CLOUD_USER_SQL} ELSE (
                                    SELECT json_extract(${SyncRecordEntityTable.payload}, '$.encryptedFields.ownerId') FROM ${SyncRecordEntityTable}
                                    WHERE ${SyncRecordEntityTable.syncZone} = ${HOUSEHOLD_SYNC_ZONE}
                                      AND ${SyncRecordEntityTable.syncId} = ${table.syncId}
                                      AND ${SyncRecordEntityTable.recordType} = ${recordType}
                                ) END`
                            })
                            .from(table)
                            .where(and(eq(table.syncZone, HOUSEHOLD_SYNC_ZONE), inArray(table.syncId, chunk)))
                    )
                );

                return rows.flatMap(({ syncId, ownerId }) =>
                    isString(syncId) ? ([[`${recordType}|${syncId}`, ownerId] as const] as const) : []
                );
            }),
            findSyncRecordsBySyncIds: Effect.fn('SyncUploadRepository.findSyncRecordsBySyncIds')(function* (syncIds: readonly string[]) {
                return yield* queryChunks(syncIds, chunk =>
                    Db.query(db => db.select().from(SyncRecordEntityTable).where(inArray(SyncRecordEntityTable.syncId, chunk)))
                );
            }),
            findWaitingMerges: Db.unsafeRead<{ readonly sync_id: string }>(SYNC_WAITING_MERGES_SQL).pipe(
                Effect.map(rows => new Set(rows.map(row => row.sync_id)))
            ),
            findReferenceIdentities: Effect.fn('SyncUploadRepository.findReferenceIdentities')(function* (
                tableName: string,
                kind: SyncReferenceKindEnum,
                ids: readonly number[]
            ) {
                const naturalKeyColumn = SYNC_NATURAL_KEY_PROPERTIES[tableName];
                const columns =
                    kind === SyncReferenceKindEnum.NATURAL_KEY
                        ? `id, NULL AS syncId, NULL AS syncZone, ${naturalKeyColumn} AS naturalKey`
                        : 'id, sync_id AS syncId, sync_zone AS syncZone, NULL AS naturalKey';

                return yield* queryChunks(ids, chunk =>
                    Db.unsafeRead<SyncReferenceIdentityRowInterface>(
                        `SELECT ${columns} FROM ${tableName} WHERE id IN (${chunk.map(() => '?').join(', ')})`,
                        chunk
                    )
                );
            }),
            findInstrumentDefinitions: Effect.fn('SyncUploadRepository.findInstrumentDefinitions')(function* (
                instrumentIds: readonly number[]
            ) {
                const quoteInstrument = alias(InstrumentEntityTable, 'quote_instrument');
                const rows = yield* queryChunks(instrumentIds, chunk =>
                    Db.query(db =>
                        db
                            .select({
                                id: InstrumentEntityTable.id,
                                code: InstrumentEntityTable.code,
                                type: InstrumentEntityTable.type,
                                name: InstrumentEntityTable.name,
                                symbol: InstrumentEntityTable.symbol,
                                priceProvider: InstrumentEntityTable.priceProvider,
                                providerInstrumentId: InstrumentEntityTable.providerInstrumentId,
                                quoteInstrumentCode: quoteInstrument.code
                            })
                            .from(InstrumentEntityTable)
                            .leftJoin(quoteInstrument, eq(InstrumentEntityTable.quoteInstrumentId, quoteInstrument.id))
                            .where(and(inArray(InstrumentEntityTable.id, chunk), isNotNull(InstrumentEntityTable.quoteInstrumentId)))
                    )
                );

                return new Map(rows.map(({ id, ...definition }) => [id, JSON.stringify(definition)]));
            })
        };
    })
}) {
    static readonly layer = Layer.effect(SyncUploadRepository, SyncUploadRepository.make);
}
