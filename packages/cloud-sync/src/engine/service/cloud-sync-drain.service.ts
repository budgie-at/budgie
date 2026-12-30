import { HOUSEHOLD_SYNC_ZONE, PERSONAL_SYNC_ZONE, SyncRecordRepository, logAndContinue } from '@budgie/contracts';
import * as Clock from 'effect/Clock';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';
import * as Queue from 'effect/Queue';
import * as Ref from 'effect/Ref';
import * as Schema from 'effect/Schema';

import { isDefined, isEmptyArray } from '@rnw-community/shared';

import { listClearedSyncFields } from '../../mapping/utils/list-cleared-sync-fields.util';
import { HouseholdShareService } from '../../share/service/household-share.service';
import { ICloudErrorCode } from '../../transport/enum/icloud-error-code.enum';
import { ICloudSyncScope } from '../../transport/enum/icloud-sync-scope.enum';
import { SyncUploadService } from '../../upload/service/sync-upload.service';
import { CloudSyncDeviceRecordSchema } from '../constant/cloud-sync-device-record-schema.constant';
import { CLOUD_SYNC_RECORDS } from '../constant/cloud-sync-records.constant';
import { SYNC_DEVICE_VERSION } from '../constant/sync-device-version.constant';
import { CloudSyncErrorReasonEnum } from '../enum/cloud-sync-error-reason.enum';
import { CloudSyncStageEnum } from '../enum/cloud-sync-stage.enum';
import { CloudSyncStatusEnum } from '../enum/cloud-sync-status.enum';
import { cloudSyncDomainLayer } from '../layer/cloud-sync-domain.layer';
import { CloudSyncHost } from '../port/cloud-sync-host.port';
import { CloudSyncInstallId } from '../port/cloud-sync-install-id.port';
import { CloudSyncTransport } from '../port/cloud-sync-transport.port';
import { buildCloudSyncKey } from '../utils/build-cloud-sync-key.util';

import { CloudSyncOwnService } from './cloud-sync-own.service';
import { CloudSyncSessionState } from './cloud-sync-session-state.service';

import type { ICloudRecordId } from '../../transport/interface/icloud-record-id.interface';
import type { ICloudRecordPayload } from '../../transport/interface/icloud-record-payload.interface';
import type { SyncRecordTargetInterface } from '../../upload/interface/sync-record-target.interface';
import type { CloudSyncTransportError } from '../error/cloud-sync-transport.error';
import type { CloudSyncEnvelopeInterface } from '../interface/cloud-sync-envelope.interface';
import type { CloudSyncPushedItemInterface } from '../interface/cloud-sync-pushed-item.interface';
import type { CloudSyncSessionInterface } from '../interface/cloud-sync-session.interface';

export class CloudSyncDrainService extends Context.Service<CloudSyncDrainService>()('@budgie/cloud-sync/CloudSyncDrainService', {
    make: Effect.gen(function* () {
        const transport = yield* CloudSyncTransport;
        const host = yield* CloudSyncHost;
        const getInstallId = yield* CloudSyncInstallId;
        const uploadService = yield* SyncUploadService;
        const recordRepository = yield* SyncRecordRepository;
        const householdShareService = yield* HouseholdShareService;
        const state = yield* CloudSyncSessionState;
        const ownService = yield* CloudSyncOwnService;
        const scope = ICloudSyncScope.PRIVATE;
        const uploadBatchSize = 200;
        const heartbeatIntervalMilliseconds = 24 * 60 * 60 * 1000;

        const isTemporary = ({ code }: CloudSyncTransportError) =>
            code === ICloudErrorCode.NETWORK_UNAVAILABLE || code === ICloudErrorCode.SERVICE_BUSY;

        const reportSendFailure = (error: CloudSyncTransportError) => state.patch(state.failurePatch(CloudSyncStageEnum.SEND, error.code));

        const stopEngineUnlocked = Effect.fnUntraced(function* (
            terminalStatus?: Partial<Pick<CloudSyncSessionInterface, 'blocked' | 'diagnostic' | 'errorReason' | 'isQuotaExceeded'>>
        ) {
            yield* transport.stopSync(scope).pipe(Effect.catchTags({ CloudSyncTransportError: () => Effect.void }));

            if ((yield* Ref.get(state.session)).isSharedEngineRunning) {
                yield* transport.stopSync(ICloudSyncScope.SHARED).pipe(Effect.catchTags({ CloudSyncTransportError: () => Effect.void }));
            }

            yield* state.clearTracking;
            yield* state.patch({
                ...terminalStatus,
                isEngineRunning: false,
                isSharedEngineRunning: false,
                isAwaitingMeta: false,
                isReconciling: false,
                isHouseholdReconciling: false,
                isFetching: false
            });
        });

        const handleSyncNowFailure = Effect.fnUntraced(function* (targetScope: ICloudSyncScope, error: CloudSyncTransportError) {
            const current = yield* Ref.get(state.session);
            const isRunning = targetScope === ICloudSyncScope.SHARED ? current.isSharedEngineRunning : current.isEngineRunning;

            if (error.code === ICloudErrorCode.SYNC_NOT_STARTED || !isRunning) {
                return;
            }

            if (error.code === ICloudErrorCode.ACCOUNT_UNAVAILABLE) {
                yield* stopEngineUnlocked({ blocked: CloudSyncStatusEnum.PAUSED_SIGNED_OUT });

                return;
            }

            const fetchingReset = targetScope === ICloudSyncScope.PRIVATE ? { isFetching: false } : {};

            if (error.code === ICloudErrorCode.QUOTA_EXCEEDED) {
                yield* state.patch({ isQuotaExceeded: true, ...fetchingReset });

                return;
            }

            if (
                isTemporary(error) ||
                (isDefined(current.blocked) &&
                    (error.code === ICloudErrorCode.UNKNOWN || error.code === ICloudErrorCode.BATCH_REQUEST_FAILED))
            ) {
                if (targetScope === ICloudSyncScope.PRIVATE) {
                    yield* state.patch({ isFetching: false });
                }

                return;
            }

            yield* state.patch({ ...state.failurePatch(CloudSyncStageEnum.SYNC, error.code), ...fetchingReset });
        }, state.locked);

        const triggerSyncNow = Effect.fn('CloudSyncDrainService.triggerSyncNow')(function* (targetScope: ICloudSyncScope) {
            const sync = { isFinished: false };

            state.syncs.set(targetScope, sync);
            yield* transport.syncNow(targetScope).pipe(
                Effect.andThen(
                    Effect.suspend(() => {
                        sync.isFinished = true;

                        return Queue.offer(state.finishedSyncs, targetScope);
                    })
                ),
                Effect.catchTag('CloudSyncTransportError', error => handleSyncNowFailure(targetScope, error)),
                logAndContinue,
                Effect.forkDetach
            );
        });

        const storeSideRecord = (envelope: CloudSyncEnvelopeInterface, systemFields: string | null) =>
            recordRepository.upsert({
                syncZone: envelope.zone,
                syncId: envelope.recordName,
                recordType: envelope.recordType,
                systemFields,
                payload: JSON.stringify(envelope),
                schemaVersion: envelope.schemaVersion
            });

        const buildPayload = (
            record: CloudSyncEnvelopeInterface,
            clearable: readonly string[],
            systemFields: string | null
        ): ICloudRecordPayload | null => {
            const zone = state.zones.get(record.zone);

            if (!isDefined(zone)) {
                return null;
            }

            return {
                zoneName: zone.zoneName,
                ownerName: zone.ownerName,
                recordName: record.recordName,
                recordType: record.recordType,
                systemFields,
                schemaVersion: record.schemaVersion,
                encryptedFields: isDefined(systemFields)
                    ? { ...record.encryptedFields, ...Object.fromEntries(clearable.map(field => [field, null])) }
                    : record.encryptedFields
            };
        };

        const pushSideRecord = Effect.fnUntraced(function* (
            recordType: string,
            recordName: string,
            encryptedFields: Readonly<Record<string, string | number>>,
            schemaVersion: number
        ) {
            const envelope: CloudSyncEnvelopeInterface = {
                recordType,
                recordName,
                zone: PERSONAL_SYNC_ZONE,
                schemaVersion,
                encryptedFields
            };
            const stored = yield* recordRepository.find(envelope.zone, recordName);
            const payload = buildPayload(envelope, [], stored?.systemFields ?? null);

            if (isDefined(payload)) {
                yield* transport.addPendingSaves(scope, [payload]);
                state.sidePending.set(buildCloudSyncKey(envelope.zone, recordName), envelope);
            }
        });

        const pushHeartbeat = Effect.fnUntraced(function* () {
            const installId = yield* getInstallId;
            const now = yield* Clock.currentTimeMillis;
            const stored = yield* recordRepository.find(PERSONAL_SYNC_ZONE, installId);
            const lastSyncedAt = Option.match(Schema.decodeUnknownOption(CloudSyncDeviceRecordSchema)(stored?.payload), {
                onNone: () => 0,
                onSome: ({ encryptedFields }) => encryptedFields.lastSyncedAt
            });

            if (
                (stored?.schemaVersion !== SYNC_DEVICE_VERSION || now - lastSyncedAt >= heartbeatIntervalMilliseconds) &&
                !state.sidePending.has(buildCloudSyncKey(PERSONAL_SYNC_ZONE, installId))
            ) {
                yield* pushSideRecord(
                    CLOUD_SYNC_RECORDS.deviceRecordType,
                    installId,
                    {
                        installId,
                        lastSyncedAt: now,
                        deviceName: host.deviceName
                    },
                    SYNC_DEVICE_VERSION
                );
            }
        });

        const drainOwnUnlocked = Effect.fnUntraced(function* () {
            const isFetchNeeded = yield* ownService
                .drain()
                .pipe(
                    Effect.catchTag('CloudSyncTransportError', error =>
                        Effect.as(isTemporary(error) ? Effect.void : reportSendFailure(error), false)
                    )
                );

            if (isFetchNeeded) {
                yield* triggerSyncNow(scope);
            }

            if (state.isOwnZoneReady() && (yield* Ref.get(state.session)).isEngineRunning) {
                yield* pushHeartbeat().pipe(Effect.tapErrorTag('CloudSyncTransportError', reportSendFailure));
            }

            yield* state.publish;
        });

        const drainUnlocked = Effect.fnUntraced(function* () {
            const download = yield* Ref.get(state.download);

            if (state.isSwitched() || isDefined(download)) {
                yield* drainOwnUnlocked();

                return;
            }

            const current = yield* Ref.get(state.session);
            const isPrivateReady = current.isEngineRunning && !current.isAwaitingMeta && !current.isReconciling;

            if (!isPrivateReady && !current.isSharedEngineRunning) {
                return;
            }

            const canSendTo = (label: string): boolean =>
                (state.scopeOf(label) === ICloudSyncScope.SHARED ? current.isSharedEngineRunning : isPrivateReady) &&
                !(current.isHouseholdReconciling && label === HOUSEHOLD_SYNC_ZONE) &&
                !state.pausedLabels.has(label);

            if (!current.isReconciling && !current.isHouseholdReconciling) {
                yield* householdShareService.reconcile();
            }

            const sendableZones = [...state.zones.keys()].filter(canSendTo);
            const skippedKeys = new Set([...state.pushed.keys(), ...state.failedKeys]);
            const privateOwnerName = yield* Ref.get(state.privateOwnerName);
            const batch = isEmptyArray(sendableZones)
                ? { saves: [], deletions: [], rejections: [] }
                : yield* uploadService.pending(
                      skippedKeys.size + state.heldKeys.size + uploadBatchSize,
                      skippedKeys,
                      sendableZones,
                      privateOwnerName
                  );
            const payloadsByScope = new Map<ICloudSyncScope, ICloudRecordPayload[]>();
            const deleteIdsByScope = new Map<ICloudSyncScope, ICloudRecordId[]>();

            state.heldKeys.clear();
            for (const rejection of batch.rejections) {
                state.failedKeys.add(buildCloudSyncKey(rejection.syncZone, rejection.syncId));
                yield* state.patch({ blocked: CloudSyncStatusEnum.ERROR, errorReason: CloudSyncErrorReasonEnum.CHANGES_REJECTED });
            }

            const candidates: CloudSyncPushedItemInterface[] = [...state.pushed.values()];
            for (const save of batch.saves) {
                candidates.push({ ...save, deleteTargets: save.staleTargets, savedSystemFields: new Map(), deletedKeys: new Set() });
            }
            for (const deletion of batch.deletions) {
                candidates.push({
                    ...deletion,
                    records: [],
                    deleteTargets: deletion.targets,
                    savedSystemFields: new Map(),
                    deletedKeys: new Set()
                });
            }

            const isMissing = (target: SyncRecordTargetInterface) =>
                !state.itemKeyByRecordKey.has(buildCloudSyncKey(target.zone, target.recordName));
            const stagedItems = candidates.flatMap(item => {
                const itemKey = buildCloudSyncKey(item.syncZone, item.syncId);
                const records = item.records.filter(isMissing);
                const deleteTargets = item.deleteTargets.filter(isMissing);

                if (state.failedKeys.has(itemKey) || (isEmptyArray(records) && isEmptyArray(deleteTargets))) {
                    return [];
                }

                if ([...records, ...deleteTargets].some(target => !sendableZones.includes(target.zone))) {
                    state.heldKeys.add(itemKey);

                    return [];
                }

                return [{ item, itemKey, records, deleteTargets }];
            });

            const registerAccepted = () => {
                for (const { item, itemKey, records, deleteTargets } of stagedItems) {
                    for (const [targets, pendingByScope] of [
                        [records, payloadsByScope],
                        [deleteTargets, deleteIdsByScope]
                    ] as const) {
                        for (const target of targets) {
                            if (pendingByScope.has(state.scopeOf(target.zone))) {
                                state.failedKeys.add(itemKey);
                            } else {
                                state.pushed.set(itemKey, item);
                                state.itemKeyByRecordKey.set(buildCloudSyncKey(target.zone, target.recordName), itemKey);
                            }
                        }
                    }
                }
            };

            const pushScopedItem = <T>(target: Map<ICloudSyncScope, T[]>, itemScope: ICloudSyncScope, item: T): void => {
                const existing = target.get(itemScope);

                if (isDefined(existing)) {
                    existing.push(item);
                } else {
                    target.set(itemScope, [item]);
                }
            };

            const saveRecordKeys = [
                ...new Map(
                    stagedItems.flatMap(({ records }) =>
                        records.map(record => [
                            buildCloudSyncKey(record.zone, record.recordName),
                            { syncZone: record.zone, syncId: record.recordName }
                        ])
                    )
                ).values()
            ];
            const storedRecords = yield* recordRepository.findByKeys(saveRecordKeys);
            const systemFieldsByKey = new Map(
                storedRecords.map(stored => [buildCloudSyncKey(stored.syncZone, stored.syncId), stored.systemFields])
            );

            for (const { records, deleteTargets } of stagedItems) {
                for (const record of records) {
                    const systemFields = systemFieldsByKey.get(buildCloudSyncKey(record.zone, record.recordName)) ?? null;
                    const payload = buildPayload(record, listClearedSyncFields(record), systemFields);

                    if (isDefined(payload)) {
                        pushScopedItem(payloadsByScope, state.scopeOf(record.zone), payload);
                    }
                }

                for (const target of deleteTargets) {
                    const zone = state.zones.get(target.zone);

                    if (isDefined(zone)) {
                        pushScopedItem(deleteIdsByScope, state.scopeOf(target.zone), {
                            zoneName: zone.zoneName,
                            ownerName: zone.ownerName,
                            recordName: target.recordName
                        });
                    }
                }
            }

            yield* Effect.gen(function* () {
                for (const [targetScope, payloads] of payloadsByScope) {
                    yield* transport.addPendingSaves(targetScope, payloads);
                    payloadsByScope.delete(targetScope);
                }

                for (const [targetScope, deleteIds] of deleteIdsByScope) {
                    yield* transport.addPendingDeletes(targetScope, deleteIds);
                    deleteIdsByScope.delete(targetScope);
                }
            }).pipe(Effect.ensuring(Effect.sync(registerAccepted)), Effect.tapError(reportSendFailure));

            if (isPrivateReady) {
                yield* pushHeartbeat().pipe(Effect.tapErrorTag('CloudSyncTransportError', reportSendFailure));
            }

            yield* state.publish;
        });

        return {
            storeSideRecord,
            pushSideRecord,
            stopEngineUnlocked,
            drainUnlocked,
            drain: state.locked(drainUnlocked()),
            triggerSyncNow
        };
    })
}) {
    static readonly layer = Layer.effect(CloudSyncDrainService, CloudSyncDrainService.make).pipe(
        Layer.provide([cloudSyncDomainLayer, CloudSyncSessionState.layer, CloudSyncOwnService.layer])
    );
}
