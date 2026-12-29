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

import { isDefined, isEmptyArray, isNotEmptyString } from '@rnw-community/shared';

import { stringifySyncJson } from '../../apply/utils/stringify-sync-json.util';
import { buildCloudSyncKey } from '../../engine/utils/build-cloud-sync-key.util';
import { encodeSyncAggregate } from '../../mapping/utils/encode-sync-aggregate.util';
import { findSyncContentType } from '../../mapping/utils/find-sync-content-type.util';
import { SyncOutboxRepository } from '../../outbox/repository/sync-outbox.repository';
import { readChangedColumns } from '../../outbox/utils/read-changed-columns.util';
import { SyncUploadRepository } from '../repository/sync-upload.repository';
import { isSyncAggregateRecordType } from '../type-guard/is-sync-aggregate-record-type.type-guard';
import { keepCreatedType } from '../utils/keep-created-type.util';
import { keepWaitingParent } from '../utils/keep-waiting-parent.util';

import { SyncAggregateLoader } from './sync-aggregate-loader.service';

import type { SyncRecordInterface } from '../../mapping/interface/sync-record.interface';
import type { SyncReferenceResolverInterface } from '../../mapping/interface/sync-reference-resolver.interface';
import type { EncodedSyncFieldsType } from '../../mapping/type/encoded-sync-fields.type';
import type { SyncAggregateRecordType } from '../../mapping/type/sync-aggregate-record-type.type';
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
        const aggregateLoader = yield* SyncAggregateLoader;
        const linkedRecordSchema = Schema.fromJsonString(Schema.Struct({ encryptedFields: Schema.Struct({ linkId: Schema.String }) }));

        const extractLinkId = (payload: string | null | undefined): string | null =>
            Option.getOrNull(
                Option.map(
                    Option.flatMap(Option.fromNullishOr(payload), Schema.decodeOption(linkedRecordSchema)),
                    ({ encryptedFields }) => encryptedFields.linkId
                )
            );

        const rejected = (row: SyncOutboxEntityInterface, reason: string): SyncUploadRejectionInterface => ({
            syncZone: row.syncZone,
            syncId: row.syncId,
            syncRevision: row.syncRevision,
            reason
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
                            ? readSyncMoveMarker(readChangedColumns(row.changedColumns), SYNC_MOVED_TO_MARKER_PREFIX)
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
                ([recordType, targets]) => aggregateLoader.load(recordType, targets),
                { concurrency: 'unbounded' }
            );
            const entries = groupedEntries.flat().map(([{ row }, loaded]) => [row, loaded] as const);
            const loadedByRow = new Map(entries);
            const resolver = yield* aggregateLoader.buildResolver(entries.map(([, loaded]) => loaded).filter(isDefined));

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

            const linkId = [home?.zone, movedFrom]
                .filter(isDefined)
                .map(zone => extractLinkId(storedByKey.get(buildCloudSyncKey(zone, home?.recordName ?? ''))?.payload))
                .find(isDefined);

            if (!isDefined(linkId)) {
                return [];
            }

            const currentLegZones = new Set(
                records.filter(record => record.recordType === SyncRecordTypeEnum.TRANSACTION_LEG).map(({ zone }) => zone)
            );

            return (legsBySyncId.get(linkId) ?? [])
                .filter(leg => !currentLegZones.has(leg.syncZone))
                .map((leg): SyncRecordTargetInterface => ({ recordName: leg.syncId, zone: leg.syncZone }));
        };

        const buildSave = (
            { row, encodedRecords, movedFrom }: SyncPendingSaveDraftInterface,
            privateOwnerName: string | null,
            metadata: SyncPendingMetadataInterface
        ): SyncUploadSaveInterface => {
            const changedColumns = readChangedColumns(row.changedColumns);
            const ownerId = metadata.householdOwnerIds.get(`${row.recordType}|${row.syncId}`) ?? null;
            const records = annotateRecords(
                encodedRecords.map(record => keepCreatedType(keepWaitingParent(record, changedColumns, metadata), metadata)),
                row,
                { ...(isNotEmptyString(movedFrom) && { movedFrom }), ...(isNotEmptyString(ownerId) && { ownerId }) },
                privateOwnerName
            );

            return {
                syncZone: row.syncZone,
                syncId: row.syncId,
                syncRevision: row.syncRevision,
                records,
                staleTargets: findStaleLegTargets(encodedRecords, movedFrom, metadata.storedByKey, metadata.legsBySyncId)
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
                    const movedTo = readSyncMoveMarker(readChangedColumns(row.changedColumns), SYNC_MOVED_TO_MARKER_PREFIX);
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
                            movedFrom: readSyncMoveMarker(readChangedColumns(row.changedColumns), SYNC_MOVED_FROM_MARKER_PREFIX)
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
                        ...saveDrafts
                            .filter(({ row }) => row.recordType === transactionRecordType)
                            .flatMap(({ row, encodedRecords, movedFrom }) => [
                                ...encodedRecords.map(({ zone, recordName }) => ({ syncZone: zone, syncId: recordName })),
                                ...[movedFrom].filter(isDefined).map(syncZone => ({ syncZone, syncId: row.syncId }))
                            ]),
                        ...pendingDeletes
                            .filter(row => row.recordType === transactionRecordType)
                            .map(row => ({ syncZone: row.syncZone, syncId: row.syncId }))
                    ].map(key => [buildCloudSyncKey(key.syncZone, key.syncId), key])
                ).values()
            ];
            const { accountOwners, budgetOwners, storedRecords, waitingMerges } = yield* Effect.all(
                {
                    accountOwners: syncUploadRepository.findHouseholdOwnerIds(SyncRecordTypeEnum.ACCOUNT, accountSyncIds),
                    budgetOwners: syncUploadRepository.findHouseholdOwnerIds(SyncRecordTypeEnum.BUDGET, budgetSyncIds),
                    storedRecords: syncRecordRepository.findByKeys(syncRecordKeys),
                    waitingMerges: syncUploadRepository.findWaitingMerges
                },
                { concurrency: 'unbounded' }
            );
            const storedByKey = new Map(storedRecords.map(record => [buildCloudSyncKey(record.syncZone, record.syncId), record]));
            const linkIds = storedRecords.map(record => extractLinkId(record.payload)).filter(isDefined);
            const linkedRecords = yield* syncUploadRepository.findSyncRecordsBySyncIds(linkIds);
            const legsBySyncId = new Map<string, (typeof SyncRecordEntityTable.$inferSelect)[]>();

            for (const leg of linkedRecords.filter(({ recordType }) => recordType === transactionLegRecordType)) {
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
                waitingMerges,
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
                        recordType: findSyncContentType(record.recordType, record.recordName, record.encryptedFields),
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
            acknowledge: Effect.fn('SyncUploadService.acknowledge')(function* (sent: readonly SyncUploadAcknowledgementInterface[]) {
                const { upserts, deletes } = yield* prepareAcknowledgeBatch(sent);

                yield* Db.transaction(
                    Effect.gen(function* () {
                        yield* syncRecordRepository.bulkUpsert(upserts);
                        yield* syncRecordRepository.markDeleted(deletes);
                        yield* syncOutboxRepository.acknowledgeBatch(sent);
                    })
                );
            })
        };
    })
}) {
    static readonly layer = Layer.effect(SyncUploadService, SyncUploadService.make).pipe(
        Layer.provide([SyncOutboxRepository.layer, SyncRecordRepository.layer, SyncUploadRepository.layer, SyncAggregateLoader.layer])
    );
}
