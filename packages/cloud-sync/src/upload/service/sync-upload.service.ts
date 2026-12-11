import {
    AccountEntityTable,
    InstrumentEntityTable,
    BudgetEntityTable,
    buildHouseholdOwnershipSql,
    CURRENT_CLOUD_USER_SQL,
    Db,
    HOUSEHOLD_SYNC_ZONE,
    SyncOutboxOperationEnum,
    SyncRecordEntityTable,
    SyncRecordTypeEnum,
    SyncRecordRepository,
    SYNC_MOVED_FROM_MARKER_PREFIX,
    SYNC_MOVED_TO_MARKER_PREFIX
} from '@budgie/contracts';
import { and, eq, getTableColumns, inArray, isNotNull, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import * as Arr from 'effect/Array';
import * as Clock from 'effect/Clock';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';
import * as Result from 'effect/Result';
import * as Schema from 'effect/Schema';

import { isDefined, isEmptyArray, isNotEmptyString, isNumber } from '@rnw-community/shared';

import { stringifySyncJson } from '../../apply/utils/stringify-sync-json.util';
import { buildCloudSyncKey } from '../../engine/utils/build-cloud-sync-key.util';
import { SYNC_NATURAL_KEY_PROPERTIES } from '../../mapping/constant/sync-natural-key-properties.constant';
import { SYNC_RECORD_DEFINITIONS } from '../../mapping/constant/sync-record-definitions.constant';
import { SyncReferenceKindEnum } from '../../mapping/enum/sync-reference-kind.enum';
import { encodeSyncAggregate } from '../../mapping/utils/encode-sync-aggregate.util';
import { SYNC_CHANGED_COLUMNS_SCHEMA } from '../../outbox/constant/sync-changed-columns-schema.constant';
import { SyncOutboxRepository } from '../../outbox/repository/sync-outbox.repository';
import { isSyncAggregateRecordType } from '../type-guard/is-sync-aggregate-record-type.type-guard';

import type { SyncIdentityInterface } from '../../mapping/interface/sync-identity.interface';
import type { SyncRecordDefinitionInterface } from '../../mapping/interface/sync-record-definition.interface';
import type { SyncRecordInterface } from '../../mapping/interface/sync-record.interface';
import type { SyncReferenceResolverInterface } from '../../mapping/interface/sync-reference-resolver.interface';
import type { EncodedSyncFieldsType } from '../../mapping/type/encoded-sync-fields.type';
import type { SyncAggregateRecordType } from '../../mapping/type/sync-aggregate-record-type.type';
import type { SyncRowInputType } from '../../mapping/type/sync-row-input.type';
import type { SyncRecordTargetInterface } from '../interface/sync-record-target.interface';
import type { SyncReferenceIdentityRowInterface } from '../interface/sync-reference-identity-row.interface';
import type { SyncUploadAcknowledgementInterface } from '../interface/sync-upload-acknowledgement.interface';
import type { SyncUploadBatchInterface } from '../interface/sync-upload-batch.interface';
import type { SyncUploadDeletionInterface } from '../interface/sync-upload-deletion.interface';
import type { SyncUploadRejectionInterface } from '../interface/sync-upload-rejection.interface';
import type { SyncUploadSaveInterface } from '../interface/sync-upload-save.interface';
import type { SyncOutboxEntityInterface, SyncRecordCreateEntityInterface } from '@budgie/contracts';

export class SyncUploadService extends Context.Service<SyncUploadService>()('@budgie/cloud-sync/SyncUploadService', {
    make: Effect.gen(function* () {
        const withSyncRecordFields = (record: SyncRecordInterface, zone: string, fields: EncodedSyncFieldsType): SyncRecordInterface => ({
            ...record,
            zone,
            encryptedFields: { ...record.encryptedFields, ...fields }
        });
        const readSyncMoveMarker = (changedColumns: readonly string[], prefix: string): string | null =>
            changedColumns.find(column => column.startsWith(prefix))?.slice(prefix.length) ?? null;
        const transactionLegRecordType: string = SyncRecordTypeEnum.TRANSACTION_LEG;
        const transactionRecordType: string = SyncRecordTypeEnum.TRANSACTION;
        const syncOutboxRepository = yield* SyncOutboxRepository;
        const syncRecordRepository = yield* SyncRecordRepository;
        const linkedRecordSchema = Schema.fromJsonString(Schema.Struct({ encryptedFields: Schema.Struct({ linkId: Schema.String }) }));

        const parseChangedColumns = (changedColumns: string): readonly string[] =>
            Option.getOrElse(Schema.decodeOption(SYNC_CHANGED_COLUMNS_SCHEMA)(changedColumns), () => []);

        const loadChildren = Effect.fnUntraced(function* (definition: SyncRecordDefinitionInterface, parentId: number) {
            const entries = yield* Effect.forEach(
                definition.children,
                ({ descriptor }) => {
                    const linkColumn = getTableColumns(descriptor.table)[descriptor.parentLink?.property ?? ''];

                    return Db.query(db => db.select().from(descriptor.table).where(eq(linkColumn, parentId))).pipe(
                        Effect.map((rows): readonly [string, readonly SyncRowInputType[]] => [descriptor.tableName, rows])
                    );
                },
                { concurrency: 'unbounded' }
            );

            return Object.fromEntries(entries);
        });

        const findReferenceIdentities = Effect.fnUntraced(function* (
            tableName: string,
            kind: SyncReferenceKindEnum,
            ids: readonly number[]
        ) {
            if (isEmptyArray(ids)) {
                return [];
            }

            const naturalKeyColumn = SYNC_NATURAL_KEY_PROPERTIES[tableName];
            const columns =
                kind === SyncReferenceKindEnum.NATURAL_KEY
                    ? `id, NULL AS syncId, NULL AS syncZone, ${naturalKeyColumn} AS naturalKey`
                    : 'id, sync_id AS syncId, sync_zone AS syncZone, NULL AS naturalKey';

            const chunks = yield* Effect.forEach(Arr.chunksOf(ids, 500), chunk =>
                Db.unsafeRead<SyncReferenceIdentityRowInterface>(
                    `SELECT ${columns} FROM ${tableName} WHERE id IN (${chunk.map(() => '?').join(', ')})`,
                    chunk
                )
            );

            return chunks.flat();
        });

        const collectWantedReferences = (
            aggregates: readonly {
                readonly definition: SyncRecordDefinitionInterface;
                readonly parent: SyncRowInputType;
                readonly children: Readonly<Record<string, readonly SyncRowInputType[]>>;
            }[]
        ) => {
            const wanted = new Map<string, { readonly kind: SyncReferenceKindEnum; readonly ids: Set<number> }>();
            const descriptorGroups = aggregates.flatMap(({ definition, parent, children }) => [
                { descriptor: definition.parent, rows: [parent] },
                ...definition.children.map(({ descriptor }) => ({ descriptor, rows: children[descriptor.tableName] ?? [] }))
            ]);

            for (const { descriptor, rows } of descriptorGroups) {
                for (const column of descriptor.columns) {
                    const { reference } = column;

                    if (isDefined(reference)) {
                        const entry = wanted.get(reference.tableName) ?? { kind: reference.kind, ids: new Set<number>() };

                        rows.map(row => row[column.property])
                            .filter(isNumber)
                            .forEach(value => entry.ids.add(value));
                        wanted.set(reference.tableName, entry);
                    }
                }
            }

            return wanted;
        };

        const loadInstrumentDefinitions = Effect.fnUntraced(function* (instrumentIds: readonly number[]) {
            if (isEmptyArray(instrumentIds)) {
                return new Map<number, string>();
            }

            const quoteInstrument = alias(InstrumentEntityTable, 'quote_instrument');
            const chunks = yield* Effect.forEach(Arr.chunksOf(instrumentIds, 500), chunk =>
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

            return new Map(chunks.flat().map(({ id, ...definition }) => [id, JSON.stringify(definition)]));
        });

        const buildBatchResolver = Effect.fnUntraced(function* (
            aggregates: readonly {
                readonly definition: SyncRecordDefinitionInterface;
                readonly parent: SyncRowInputType;
                readonly children: Readonly<Record<string, readonly SyncRowInputType[]>>;
            }[]
        ) {
            const wanted = collectWantedReferences(aggregates);
            const wantedEntries = [...wanted.entries()].filter(([, { ids }]) => ids.size > 0);
            const instrumentIds = [...(wanted.get('instruments')?.ids ?? [])];

            const { referenceResults, instrumentDefinitions } = yield* Effect.all(
                {
                    referenceResults: Effect.forEach(
                        wantedEntries,
                        ([tableName, { kind, ids }]) =>
                            findReferenceIdentities(tableName, kind, [...ids]).pipe(Effect.map(rows => [tableName, rows] as const)),
                        { concurrency: 'unbounded' }
                    ),
                    instrumentDefinitions: loadInstrumentDefinitions(instrumentIds)
                },
                { concurrency: 'unbounded' }
            );

            const identities = new Map<string, Map<number, SyncIdentityInterface>>();
            const naturalKeys = new Map<string, Map<number, string>>();

            for (const [tableName, rows] of referenceResults) {
                const tableIdentities = new Map<number, SyncIdentityInterface>();
                const tableNaturalKeys = new Map<number, string>();

                for (const row of rows) {
                    if (isNotEmptyString(row.syncId) && isNotEmptyString(row.syncZone)) {
                        tableIdentities.set(row.id, { syncId: row.syncId, syncZone: row.syncZone });
                    }

                    if (isNotEmptyString(row.naturalKey)) {
                        tableNaturalKeys.set(row.id, row.naturalKey);
                    }
                }

                identities.set(tableName, tableIdentities);
                naturalKeys.set(tableName, tableNaturalKeys);
            }

            return {
                findInstrumentDefinition: localId => instrumentDefinitions.get(localId) ?? null,
                findSyncIdentity: (tableName, localId) => identities.get(tableName)?.get(localId) ?? null,
                findNaturalKey: (tableName, localId) => naturalKeys.get(tableName)?.get(localId) ?? null
            } satisfies SyncReferenceResolverInterface;
        });

        const rejected = (row: SyncOutboxEntityInterface, reason: string): SyncUploadRejectionInterface => ({
            syncZone: row.syncZone,
            syncId: row.syncId,
            syncRevision: row.syncRevision,
            reason
        });

        const findStaleLegTargets = Effect.fnUntraced(function* (records: readonly SyncRecordInterface[]) {
            const home = records.find(record => record.recordType === SyncRecordTypeEnum.TRANSACTION);

            if (!isDefined(home)) {
                return [];
            }

            const stored = yield* syncRecordRepository.find(home.zone, home.recordName);
            const linked = Option.flatMap(Option.fromNullishOr(stored?.payload), Schema.decodeOption(linkedRecordSchema));

            if (Option.isNone(linked)) {
                return [];
            }

            const currentLegZones = new Set(
                records.filter(record => record.recordType === SyncRecordTypeEnum.TRANSACTION_LEG).map(({ zone }) => zone)
            );
            const storedLegs = (yield* syncRecordRepository.findBySyncId(linked.value.encryptedFields.linkId)).filter(
                record => record.recordType === transactionLegRecordType
            );

            return storedLegs
                .filter(leg => !currentLegZones.has(leg.syncZone))
                .map((leg): SyncRecordTargetInterface => ({ recordName: leg.syncId, zone: leg.syncZone }));
        });

        const loadRowAggregate = Effect.fnUntraced(function* (recordType: SyncAggregateRecordType, syncZone: string, syncId: string) {
            const definition = SYNC_RECORD_DEFINITIONS[recordType];
            const parentColumns = getTableColumns(definition.parent.table);
            const parentRows: readonly SyncRowInputType[] = yield* Db.query(db =>
                db
                    .select()
                    .from(definition.parent.table)
                    .where(and(eq(parentColumns['syncZone'], syncZone), eq(parentColumns['syncId'], syncId)))
                    .limit(1)
            );
            const parent = parentRows.at(0);
            const parentId = parent?.['id'];

            if (!isDefined(parent) || !isNumber(parentId)) {
                return null;
            }

            const children = yield* loadChildren(definition, parentId);

            return { recordType, definition, parent, children };
        });

        const encodeLoadedAggregate = (
            recordType: SyncAggregateRecordType,
            loaded: { readonly parent: SyncRowInputType; readonly children: Readonly<Record<string, readonly SyncRowInputType[]>> } | null,
            resolver: SyncReferenceResolverInterface
        ) => {
            if (!isDefined(loaded)) {
                return Result.fail(`Parent row missing for ${recordType}`);
            }

            const encoded = encodeSyncAggregate({ recordType, parent: loaded.parent, children: loaded.children }, resolver);

            return Result.isFailure(encoded)
                ? Result.fail(`${encoded.failure.name}: ${encoded.failure.message}`)
                : Result.succeed(encoded.success);
        };

        const findHouseholdOwnerId = (row: SyncOutboxEntityInterface, recordType: SyncAggregateRecordType) => {
            if (
                row.syncZone !== HOUSEHOLD_SYNC_ZONE ||
                (recordType !== SyncRecordTypeEnum.ACCOUNT && recordType !== SyncRecordTypeEnum.BUDGET)
            ) {
                return Effect.succeed(null);
            }

            const table = recordType === SyncRecordTypeEnum.ACCOUNT ? AccountEntityTable : BudgetEntityTable;

            return Db.query(db =>
                db
                    .select({
                        ownerId: sql<
                            string | null
                        >`CASE WHEN ${buildHouseholdOwnershipSql(recordType)} THEN ${CURRENT_CLOUD_USER_SQL} ELSE (
                            SELECT json_extract(${SyncRecordEntityTable.payload}, '$.encryptedFields.ownerId') FROM ${SyncRecordEntityTable}
                            WHERE ${SyncRecordEntityTable.syncZone} = ${HOUSEHOLD_SYNC_ZONE}
                              AND ${SyncRecordEntityTable.syncId} = ${row.syncId}
                              AND ${SyncRecordEntityTable.recordType} = ${recordType}
                        ) END`
                    })
                    .from(table)
                    .where(and(eq(table.syncZone, HOUSEHOLD_SYNC_ZONE), eq(table.syncId, row.syncId)))
                    .limit(1)
            ).pipe(Effect.map(rows => rows.at(0)?.ownerId ?? null));
        };

        const annotateRecords = (
            records: readonly SyncRecordInterface[],
            row: SyncOutboxEntityInterface,
            homeFields: EncodedSyncFieldsType,
            legOwnerName: string | null
        ) =>
            records.map(record => {
                if (record.recordType === SyncRecordTypeEnum.TRANSACTION_LEG && isNotEmptyString(legOwnerName)) {
                    return withSyncRecordFields(record, record.zone, { privateOwnerName: legOwnerName });
                }

                return record.recordName === row.syncId && record.zone === row.syncZone
                    ? withSyncRecordFields(record, record.zone, homeFields)
                    : record;
            });

        const buildSave = Effect.fnUntraced(function* (
            row: SyncOutboxEntityInterface,
            privateOwnerName: string | null,
            loaded: { readonly parent: SyncRowInputType; readonly children: Readonly<Record<string, readonly SyncRowInputType[]>> } | null,
            resolver: SyncReferenceResolverInterface
        ) {
            if (!isSyncAggregateRecordType(row.recordType)) {
                return rejected(row, `Unknown record type ${row.recordType}`);
            }

            const encoded = encodeLoadedAggregate(row.recordType, loaded, resolver);

            if (Result.isFailure(encoded)) {
                return rejected(row, encoded.failure);
            }

            const movedFrom = readSyncMoveMarker(parseChangedColumns(row.changedColumns), SYNC_MOVED_FROM_MARKER_PREFIX);
            const ownerId = yield* findHouseholdOwnerId(row, row.recordType);
            const records = annotateRecords(
                encoded.success,
                row,
                { ...(isNotEmptyString(movedFrom) && { movedFrom }), ...(isNotEmptyString(ownerId) && { ownerId }) },
                privateOwnerName
            );

            return {
                syncZone: row.syncZone,
                syncId: row.syncId,
                syncRevision: row.syncRevision,
                records,
                staleTargets: yield* findStaleLegTargets(records)
            } satisfies SyncUploadSaveInterface;
        });

        const buildTombstone = Effect.fnUntraced(function* (
            row: SyncOutboxEntityInterface,
            movedTo: string,
            loaded: { readonly parent: SyncRowInputType; readonly children: Readonly<Record<string, readonly SyncRowInputType[]>> } | null,
            resolver: SyncReferenceResolverInterface
        ) {
            if (!isSyncAggregateRecordType(row.recordType)) {
                return null;
            }

            const encoded = encodeLoadedAggregate(row.recordType, loaded, resolver);

            if (Result.isFailure(encoded)) {
                return null;
            }

            const target = encoded.success.find(record => record.recordName === row.syncId && record.zone === movedTo);

            if (!isDefined(target)) {
                return null;
            }

            const fields = Object.fromEntries(
                Object.entries(target.encryptedFields).filter(([field]) => !['linkId', 'legCount', 'legEntryPrivate'].includes(field))
            );
            const deletedAt = yield* Clock.currentTimeMillis;

            return {
                syncZone: row.syncZone,
                syncId: row.syncId,
                syncRevision: row.syncRevision,
                records: [withSyncRecordFields({ ...target, encryptedFields: fields }, row.syncZone, { deletedAt, movedTo })],
                staleTargets: []
            } satisfies SyncUploadSaveInterface;
        });

        const buildDeletion = Effect.fnUntraced(function* (row: SyncOutboxEntityInterface) {
            const homeTarget: SyncRecordTargetInterface = { recordName: row.syncId, zone: row.syncZone };

            if (row.recordType !== transactionRecordType) {
                return { syncZone: row.syncZone, syncId: row.syncId, syncRevision: row.syncRevision, targets: [homeTarget] };
            }

            const stored = yield* syncRecordRepository.find(row.syncZone, row.syncId);
            const linked = Option.flatMap(Option.fromNullishOr(stored?.payload), Schema.decodeOption(linkedRecordSchema));
            const legs = Option.isSome(linked) ? yield* syncRecordRepository.findBySyncId(linked.value.encryptedFields.linkId) : [];

            return {
                syncZone: row.syncZone,
                syncId: row.syncId,
                syncRevision: row.syncRevision,
                targets: [homeTarget, ...legs.map(leg => ({ recordName: leg.syncId, zone: leg.syncZone }))]
            } satisfies SyncUploadDeletionInterface;
        });

        const loadPendingAggregates = Effect.fnUntraced(function* (rows: readonly SyncOutboxEntityInterface[]) {
            const entries = yield* Effect.forEach(
                rows,
                Effect.fnUntraced(function* (row) {
                    if (!isSyncAggregateRecordType(row.recordType)) {
                        return [row, null] as const;
                    }

                    if (row.operation === SyncOutboxOperationEnum.DELETE) {
                        const movedTo = readSyncMoveMarker(parseChangedColumns(row.changedColumns), SYNC_MOVED_TO_MARKER_PREFIX);
                        const loaded = isNotEmptyString(movedTo) ? yield* loadRowAggregate(row.recordType, movedTo, row.syncId) : null;

                        return [row, loaded] as const;
                    }

                    return [row, yield* loadRowAggregate(row.recordType, row.syncZone, row.syncId)] as const;
                }),
                { concurrency: 'unbounded' }
            );
            const loadedByRow = new Map(entries);
            const resolver = yield* buildBatchResolver(entries.map(([, loaded]) => loaded).filter(isDefined));

            return { loadedByRow, resolver };
        });

        const prepareAcknowledgeBatch = Effect.fnUntraced(function* (sent: readonly SyncUploadAcknowledgementInterface[]) {
            const upsertsByKey = new Map<string, SyncRecordCreateEntityInterface>();
            const deletesByKey = new Map<string, { readonly syncZone: string; readonly syncId: string }>();

            for (const item of sent) {
                for (const { record, systemFields } of item.sentRecords) {
                    const key = buildCloudSyncKey(record.zone, record.recordName);
                    const payload = yield* stringifySyncJson(record);

                    deletesByKey.delete(key);
                    upsertsByKey.set(key, {
                        syncZone: record.zone,
                        syncId: record.recordName,
                        recordType: record.recordType,
                        systemFields,
                        payload,
                        schemaVersion: record.schemaVersion
                    });
                }

                for (const target of item.deletedTargets) {
                    const key = buildCloudSyncKey(target.zone, target.recordName);

                    upsertsByKey.delete(key);
                    deletesByKey.set(key, { syncZone: target.zone, syncId: target.recordName });
                }
            }

            return { upserts: [...upsertsByKey.values()], deletes: [...deletesByKey.values()] };
        });

        return {
            pending: Effect.fn('SyncUploadService.pending')(function* (
                limit: number,
                skippedKeys: ReadonlySet<string>,
                sendableZones: readonly string[],
                privateOwnerName: string | null
            ) {
                const rows = (yield* syncOutboxRepository.findPending(limit, sendableZones)).filter(
                    row => !skippedKeys.has(buildCloudSyncKey(row.syncZone, row.syncId))
                );
                const { loadedByRow, resolver } = yield* loadPendingAggregates(rows);
                const saves: SyncUploadSaveInterface[] = [];
                const deletions: SyncUploadDeletionInterface[] = [];
                const rejections: SyncUploadRejectionInterface[] = [];

                for (const row of rows) {
                    const loaded = loadedByRow.get(row) ?? null;

                    if (row.operation === SyncOutboxOperationEnum.DELETE) {
                        const movedTo = readSyncMoveMarker(parseChangedColumns(row.changedColumns), SYNC_MOVED_TO_MARKER_PREFIX);
                        const tombstone = isNotEmptyString(movedTo) ? yield* buildTombstone(row, movedTo, loaded, resolver) : null;

                        if (isDefined(tombstone)) {
                            saves.push(tombstone);
                        } else {
                            const deletion = yield* buildDeletion(row);

                            deletions.push(deletion);
                        }
                    } else {
                        const save = yield* buildSave(row, privateOwnerName, loaded, resolver);

                        if ('reason' in save) {
                            rejections.push(save);
                        } else {
                            saves.push(save);
                        }
                    }
                }

                return { saves, deletions, rejections } satisfies SyncUploadBatchInterface;
            }),
            acknowledge: Effect.fn('SyncUploadService.acknowledge')(function* (sent: readonly SyncUploadAcknowledgementInterface[]) {
                const { upserts, deletes } = yield* prepareAcknowledgeBatch(sent);

                yield* Db.transaction(
                    Effect.gen(function* () {
                        yield* syncRecordRepository.bulkUpsert(upserts);
                        yield* syncRecordRepository.bulkRemove(deletes);
                        yield* syncOutboxRepository.acknowledgeBatch(sent);
                    })
                );
            })
        };
    })
}) {
    static readonly layer = Layer.effect(SyncUploadService, SyncUploadService.make).pipe(
        Layer.provide([SyncOutboxRepository.layer, SyncRecordRepository.layer])
    );
}
