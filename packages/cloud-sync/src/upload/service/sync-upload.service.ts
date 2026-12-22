import {
    Db,
    HOUSEHOLD_SYNC_ZONE,
    SyncOutboxOperationEnum,
    SyncRecordEntityTable,
    SyncRecordTypeEnum,
    SyncRecordRepository,
    SYNC_MOVED_FROM_MARKER_PREFIX,
    SYNC_MOVED_TO_MARKER_PREFIX
} from '@budgie/contracts';
import * as Clock from 'effect/Clock';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';
import * as Result from 'effect/Result';
import * as Schema from 'effect/Schema';

import { isDefined, isEmptyArray, isNotEmptyString, isNumber, isString } from '@rnw-community/shared';

import { SyncApplyRepository } from '../../apply/repository/sync-apply.repository';
import { stringifySyncJson } from '../../apply/utils/stringify-sync-json.util';
import { buildCloudSyncKey } from '../../engine/utils/build-cloud-sync-key.util';
import { SYNC_RECORD_DEFINITIONS } from '../../mapping/constant/sync-record-definitions.constant';
import { SyncReferenceKindEnum } from '../../mapping/enum/sync-reference-kind.enum';
import { encodeSyncAggregate } from '../../mapping/utils/encode-sync-aggregate.util';
import { SYNC_CHANGED_COLUMNS_SCHEMA } from '../../outbox/constant/sync-changed-columns-schema.constant';
import { SyncOutboxRepository } from '../../outbox/repository/sync-outbox.repository';
import { SyncUploadRepository } from '../repository/sync-upload.repository';
import { isSyncAggregateRecordType } from '../type-guard/is-sync-aggregate-record-type.type-guard';

import type { SyncIdentityInterface } from '../../mapping/interface/sync-identity.interface';
import type { SyncRecordInterface } from '../../mapping/interface/sync-record.interface';
import type { SyncReferenceResolverInterface } from '../../mapping/interface/sync-reference-resolver.interface';
import type { EncodedSyncFieldsType } from '../../mapping/type/encoded-sync-fields.type';
import type { SyncAggregateRecordType } from '../../mapping/type/sync-aggregate-record-type.type';
import type { SyncRowInputType } from '../../mapping/type/sync-row-input.type';
import type { SyncLoadedAggregateInterface } from '../interface/sync-loaded-aggregate.interface';
import type { SyncPendingMetadataInterface } from '../interface/sync-pending-metadata.interface';
import type { SyncPendingSaveDraftInterface } from '../interface/sync-pending-save-draft.interface';
import type { SyncRecordTargetInterface } from '../interface/sync-record-target.interface';
import type { SyncUploadAcknowledgementInterface } from '../interface/sync-upload-acknowledgement.interface';
import type { SyncUploadBatchInterface } from '../interface/sync-upload-batch.interface';
import type { SyncUploadDeletionInterface } from '../interface/sync-upload-deletion.interface';
import type { SyncUploadRejectionInterface } from '../interface/sync-upload-rejection.interface';
import type { SyncUploadSaveInterface } from '../interface/sync-upload-save.interface';
import type { SyncPendingSaveEntryType } from '../type/sync-pending-save-entry.type';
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
        const accountRecordType: string = SyncRecordTypeEnum.ACCOUNT;
        const budgetRecordType: string = SyncRecordTypeEnum.BUDGET;
        const transactionLegRecordType: string = SyncRecordTypeEnum.TRANSACTION_LEG;
        const transactionRecordType: string = SyncRecordTypeEnum.TRANSACTION;
        const syncOutboxRepository = yield* SyncOutboxRepository;
        const syncRecordRepository = yield* SyncRecordRepository;
        const syncUploadRepository = yield* SyncUploadRepository;
        const syncApplyRepository = yield* SyncApplyRepository;
        const linkedRecordSchema = Schema.fromJsonString(Schema.Struct({ encryptedFields: Schema.Struct({ linkId: Schema.String }) }));

        const parseChangedColumns = (changedColumns: string): readonly string[] =>
            Option.getOrElse(Schema.decodeOption(SYNC_CHANGED_COLUMNS_SCHEMA)(changedColumns), () => []);

        const extractLinkId = (payload: string | null | undefined): string | null =>
            Option.getOrNull(
                Option.map(
                    Option.flatMap(Option.fromNullishOr(payload), Schema.decodeOption(linkedRecordSchema)),
                    ({ encryptedFields }) => encryptedFields.linkId
                )
            );

        const collectWantedReferences = (aggregates: readonly SyncLoadedAggregateInterface[]) => {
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

        const buildBatchResolver = Effect.fnUntraced(function* (aggregates: readonly SyncLoadedAggregateInterface[]) {
            const wanted = collectWantedReferences(aggregates);
            const wantedEntries = [...wanted.entries()].filter(([, { ids }]) => ids.size > 0);
            const instrumentIds = [...(wanted.get('instruments')?.ids ?? [])];
            const { referenceResults, instrumentDefinitions } = yield* Effect.all(
                {
                    referenceResults: Effect.forEach(
                        wantedEntries,
                        ([tableName, { kind, ids }]) =>
                            syncUploadRepository
                                .findReferenceIdentities(tableName, kind, [...ids])
                                .pipe(Effect.map(rows => [tableName, rows] as const)),
                        { concurrency: 'unbounded' }
                    ),
                    instrumentDefinitions: syncUploadRepository.findInstrumentDefinitions(instrumentIds)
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

        const loadAggregatesForType = Effect.fnUntraced(function* (
            recordType: SyncAggregateRecordType,
            targets: readonly { readonly row: SyncOutboxEntityInterface; readonly targetZone: string; readonly syncId: string }[]
        ) {
            const definition = SYNC_RECORD_DEFINITIONS[recordType];
            const parentRows = yield* syncUploadRepository.findParentsByIdentities(
                definition.parent.table,
                targets.map(target => target.targetZone),
                targets.map(target => target.syncId)
            );
            const parentByKey = new Map<string, SyncRowInputType>(
                parentRows.flatMap(parent =>
                    isString(parent['syncZone']) && isString(parent['syncId'])
                        ? [[buildCloudSyncKey(parent['syncZone'], parent['syncId']), parent]]
                        : []
                )
            );
            const parentIds = [
                ...new Set(
                    targets.map(target => parentByKey.get(buildCloudSyncKey(target.targetZone, target.syncId))?.['id']).filter(isNumber)
                )
            ];
            const childrenEntries = isEmptyArray(parentIds)
                ? []
                : yield* Effect.forEach(
                      definition.children,
                      Effect.fnUntraced(function* ({ descriptor }) {
                          const linkProperty = descriptor.parentLink?.property ?? '';
                          const childRows = yield* syncUploadRepository.findChildrenByParentIds(descriptor.table, linkProperty, parentIds);
                          const byParentId = new Map<number, SyncRowInputType[]>();

                          for (const childRow of childRows) {
                              const parentId = childRow[linkProperty];

                              if (isNumber(parentId)) {
                                  const existing = byParentId.get(parentId);

                                  if (isDefined(existing)) {
                                      existing.push(childRow);
                                  } else {
                                      byParentId.set(parentId, [childRow]);
                                  }
                              }
                          }

                          return [descriptor.tableName, byParentId] as const;
                      }),
                      { concurrency: 'unbounded' }
                  );
            const childrenByTable = new Map(childrenEntries);

            return targets.map(target => {
                const parent = parentByKey.get(buildCloudSyncKey(target.targetZone, target.syncId));
                const parentId = parent?.['id'];

                if (!isDefined(parent) || !isNumber(parentId)) {
                    return [target.row, null] as const;
                }

                const children = Object.fromEntries(
                    definition.children.map(({ descriptor }) => [
                        descriptor.tableName,
                        childrenByTable.get(descriptor.tableName)?.get(parentId) ?? []
                    ])
                );

                return [target.row, { recordType, definition, parent, children } satisfies SyncLoadedAggregateInterface] as const;
            });
        });

        const loadPendingAggregates = Effect.fnUntraced(function* (rows: readonly SyncOutboxEntityInterface[]) {
            const targetsByType = new Map<
                SyncAggregateRecordType,
                { readonly row: SyncOutboxEntityInterface; readonly targetZone: string; readonly syncId: string }[]
            >();

            for (const row of rows) {
                if (isSyncAggregateRecordType(row.recordType)) {
                    const targetZone =
                        row.operation === SyncOutboxOperationEnum.DELETE
                            ? readSyncMoveMarker(parseChangedColumns(row.changedColumns), SYNC_MOVED_TO_MARKER_PREFIX)
                            : row.syncZone;

                    if (isNotEmptyString(targetZone)) {
                        const existing = targetsByType.get(row.recordType);
                        const target = { row, targetZone, syncId: row.syncId };

                        if (isDefined(existing)) {
                            existing.push(target);
                        } else {
                            targetsByType.set(row.recordType, [target]);
                        }
                    }
                }
            }

            const groupedEntries = yield* Effect.forEach(
                [...targetsByType.entries()],
                ([recordType, targets]) => loadAggregatesForType(recordType, targets),
                { concurrency: 'unbounded' }
            );
            const entries = groupedEntries.flat();
            const loadedByRow = new Map(entries);
            const resolver = yield* buildBatchResolver(entries.map(([, loaded]) => loaded).filter(isDefined));

            return { loadedByRow, resolver };
        });

        const encodeLoadedAggregate = (
            recordType: SyncAggregateRecordType,
            loaded: SyncLoadedAggregateInterface | null,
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

        const findStaleLegTargets = (
            records: readonly SyncRecordInterface[],
            movedFrom: string | null,
            storedByKey: ReadonlyMap<string, typeof SyncRecordEntityTable.$inferSelect>,
            legsBySyncId: ReadonlyMap<string, readonly (typeof SyncRecordEntityTable.$inferSelect)[]>
        ): readonly SyncRecordTargetInterface[] => {
            const home = records.find(record => record.recordType === SyncRecordTypeEnum.TRANSACTION);

            if (!isDefined(home)) {
                return [];
            }

            const linkId = [home.zone, movedFrom]
                .filter(isDefined)
                .map(zone => extractLinkId(storedByKey.get(buildCloudSyncKey(zone, home.recordName))?.payload))
                .find(isDefined);

            if (!isDefined(linkId)) {
                return [];
            }

            const currentLegZones = new Set(
                records.filter(record => record.recordType === SyncRecordTypeEnum.TRANSACTION_LEG).map(({ zone }) => zone)
            );
            const storedLegs = (legsBySyncId.get(linkId) ?? []).filter(record => record.recordType === transactionLegRecordType);

            return storedLegs
                .filter(leg => !currentLegZones.has(leg.syncZone))
                .map((leg): SyncRecordTargetInterface => ({ recordName: leg.syncId, zone: leg.syncZone }));
        };

        const buildSave = (
            draft: SyncPendingSaveDraftInterface,
            privateOwnerName: string | null,
            metadata: SyncPendingMetadataInterface
        ): SyncUploadSaveInterface => {
            const { row, encodedRecords, movedFrom } = draft;
            const ownerId = metadata.householdOwnerIds.get(`${row.recordType}|${row.syncId}`) ?? null;
            const records = annotateRecords(
                encodedRecords,
                row,
                { ...(isNotEmptyString(movedFrom) && { movedFrom }), ...(isNotEmptyString(ownerId) && { ownerId }) },
                privateOwnerName
            );

            return {
                syncZone: row.syncZone,
                syncId: row.syncId,
                syncRevision: row.syncRevision,
                records,
                staleTargets: findStaleLegTargets(records, movedFrom, metadata.storedByKey, metadata.legsBySyncId)
            };
        };

        const buildTombstone = Effect.fnUntraced(function* (
            row: SyncOutboxEntityInterface,
            movedTo: string,
            loaded: SyncLoadedAggregateInterface | null,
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

        const buildDeletion = (
            row: SyncOutboxEntityInterface,
            storedByKey: ReadonlyMap<string, typeof SyncRecordEntityTable.$inferSelect>,
            legsBySyncId: ReadonlyMap<string, readonly (typeof SyncRecordEntityTable.$inferSelect)[]>
        ): SyncUploadDeletionInterface => {
            const homeTarget: SyncRecordTargetInterface = { recordName: row.syncId, zone: row.syncZone };

            if (row.recordType !== transactionRecordType) {
                return { syncZone: row.syncZone, syncId: row.syncId, syncRevision: row.syncRevision, targets: [homeTarget] };
            }

            const linkId = extractLinkId(storedByKey.get(buildCloudSyncKey(row.syncZone, row.syncId))?.payload);
            const legs = isDefined(linkId) ? (legsBySyncId.get(linkId) ?? []) : [];

            return {
                syncZone: row.syncZone,
                syncId: row.syncId,
                syncRevision: row.syncRevision,
                targets: [homeTarget, ...legs.map(leg => ({ recordName: leg.syncId, zone: leg.syncZone }))]
            };
        };

        const preparePendingDrafts = Effect.fnUntraced(function* (
            rows: readonly SyncOutboxEntityInterface[],
            loadedByRow: ReadonlyMap<SyncOutboxEntityInterface, SyncLoadedAggregateInterface | null>,
            resolver: SyncReferenceResolverInterface
        ) {
            const saveEntries: SyncPendingSaveEntryType[] = [];
            const pendingDeletes: SyncOutboxEntityInterface[] = [];
            const rejections: SyncUploadRejectionInterface[] = [];

            for (const row of rows) {
                const loaded = loadedByRow.get(row) ?? null;

                if (row.operation === SyncOutboxOperationEnum.DELETE) {
                    const movedTo = readSyncMoveMarker(parseChangedColumns(row.changedColumns), SYNC_MOVED_TO_MARKER_PREFIX);
                    const tombstone = isNotEmptyString(movedTo) ? yield* buildTombstone(row, movedTo, loaded, resolver) : null;

                    if (isDefined(tombstone)) {
                        saveEntries.push({ kind: 'tombstone', save: tombstone });
                    } else {
                        pendingDeletes.push(row);
                    }
                } else if (isSyncAggregateRecordType(row.recordType)) {
                    const encoded = encodeLoadedAggregate(row.recordType, loaded, resolver);

                    if (Result.isFailure(encoded)) {
                        rejections.push(rejected(row, encoded.failure));
                    } else {
                        saveEntries.push({
                            kind: 'save',
                            row,
                            encodedRecords: encoded.success,
                            movedFrom: readSyncMoveMarker(parseChangedColumns(row.changedColumns), SYNC_MOVED_FROM_MARKER_PREFIX)
                        });
                    }
                } else {
                    rejections.push(rejected(row, `Unknown record type ${row.recordType}`));
                }
            }

            return { saveEntries, pendingDeletes, rejections };
        });

        const preloadPendingMetadata = Effect.fnUntraced(function* (
            saveEntries: readonly SyncPendingSaveEntryType[],
            pendingDeletes: readonly SyncOutboxEntityInterface[]
        ) {
            const saveDrafts = saveEntries.flatMap(entry => (entry.kind === 'save' ? [entry] : []));
            const accountSyncIds = saveDrafts
                .filter(({ row }) => row.syncZone === HOUSEHOLD_SYNC_ZONE && row.recordType === accountRecordType)
                .map(({ row }) => row.syncId);
            const budgetSyncIds = saveDrafts
                .filter(({ row }) => row.syncZone === HOUSEHOLD_SYNC_ZONE && row.recordType === budgetRecordType)
                .map(({ row }) => row.syncId);
            const syncRecordKeys = [
                ...new Map(
                    [
                        ...saveDrafts.flatMap(({ encodedRecords, movedFrom }) => {
                            const home = encodedRecords.find(record => record.recordType === SyncRecordTypeEnum.TRANSACTION);

                            return isDefined(home)
                                ? [home.zone, movedFrom].filter(isDefined).map(syncZone => ({ syncZone, syncId: home.recordName }))
                                : [];
                        }),
                        ...pendingDeletes
                            .filter(row => row.recordType === transactionRecordType)
                            .map(row => ({ syncZone: row.syncZone, syncId: row.syncId }))
                    ].map(key => [buildCloudSyncKey(key.syncZone, key.syncId), key])
                ).values()
            ];
            const { accountOwners, budgetOwners, storedRecords } = yield* Effect.all(
                {
                    accountOwners: syncUploadRepository.findHouseholdOwnerIds(SyncRecordTypeEnum.ACCOUNT, accountSyncIds),
                    budgetOwners: syncUploadRepository.findHouseholdOwnerIds(SyncRecordTypeEnum.BUDGET, budgetSyncIds),
                    storedRecords: syncRecordRepository.findByKeys(syncRecordKeys)
                },
                { concurrency: 'unbounded' }
            );
            const storedByKey = new Map(storedRecords.map(record => [buildCloudSyncKey(record.syncZone, record.syncId), record]));
            const linkIds = storedRecords.map(record => extractLinkId(record.payload)).filter(isDefined);
            const legRecords = yield* syncUploadRepository.findSyncRecordsBySyncIds(linkIds);
            const legsBySyncId = new Map<string, (typeof SyncRecordEntityTable.$inferSelect)[]>();

            for (const leg of legRecords) {
                const existing = legsBySyncId.get(leg.syncId);

                if (isDefined(existing)) {
                    existing.push(leg);
                } else {
                    legsBySyncId.set(leg.syncId, [leg]);
                }
            }

            return {
                householdOwnerIds: new Map<string, string | null>([...accountOwners, ...budgetOwners]),
                storedByKey,
                legsBySyncId
            } satisfies SyncPendingMetadataInterface;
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

                if (isEmptyArray(rows)) {
                    return { saves: [], deletions: [], rejections: [] } satisfies SyncUploadBatchInterface;
                }

                const { loadedByRow, resolver } = yield* loadPendingAggregates(rows);
                const { saveEntries, pendingDeletes, rejections } = yield* preparePendingDrafts(rows, loadedByRow, resolver);
                const metadata = yield* preloadPendingMetadata(saveEntries, pendingDeletes);
                const saves = saveEntries.map(entry =>
                    entry.kind === 'tombstone' ? entry.save : buildSave(entry, privateOwnerName, metadata)
                );
                const deletions = pendingDeletes.map(row => buildDeletion(row, metadata.storedByKey, metadata.legsBySyncId));

                return { saves, deletions, rejections } satisfies SyncUploadBatchInterface;
            }),
            releaseSuperseded: (targets: readonly SyncRecordTargetInterface[]) =>
                syncApplyRepository.removePendingBatch(targets.map(({ zone, recordName }) => ({ syncZone: zone, syncId: recordName }))),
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
        Layer.provide([SyncOutboxRepository.layer, SyncRecordRepository.layer, SyncUploadRepository.layer, SyncApplyRepository.layer])
    );
}
