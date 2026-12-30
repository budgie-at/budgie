import { HOUSEHOLD_SYNC_ZONE, SyncIdentityRepository } from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Ref from 'effect/Ref';

import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import { SyncPendingRepository } from '../../apply/repository/sync-pending.repository';
import { SyncApplyService } from '../../apply/service/sync-apply.service';
import { SyncAutomationService } from '../../automation/service/sync-automation.service';
import { ICloudErrorCode } from '../../transport/enum/icloud-error-code.enum';
import { SyncUploadService } from '../../upload/service/sync-upload.service';
import { CLOUD_SYNC_RECORDS } from '../constant/cloud-sync-records.constant';
import { CloudSyncStageEnum } from '../enum/cloud-sync-stage.enum';
import { cloudSyncDomainLayer } from '../layer/cloud-sync-domain.layer';
import { CloudSyncStateStore } from '../port/cloud-sync-state-store.port';
import { automateSyncApplyResult } from '../utils/automate-sync-apply-result.util';
import { buildCloudSyncKey } from '../utils/build-cloud-sync-key.util';
import { isCloudSyncSideRecordType } from '../utils/is-cloud-sync-side-record-type.util';
import { mergeSyncApplyResults } from '../utils/merge-sync-apply-results.util';
import { toCloudSyncEnvelope } from '../utils/to-cloud-sync-envelope.util';

import { CloudSyncDrainService } from './cloud-sync-drain.service';
import { CloudSyncEngineService } from './cloud-sync-engine.service';
import { CloudSyncHouseholdService } from './cloud-sync-household.service';
import { CloudSyncOwnService } from './cloud-sync-own.service';
import { CloudSyncSessionState } from './cloud-sync-session-state.service';
import { CloudSyncSwitchService } from './cloud-sync-switch.service';

import type { ICloudFailedSave } from '../../transport/interface/icloud-failed-save.interface';
import type { ICloudSentChangesEvent } from '../../transport/interface/icloud-sent-changes-event.interface';

export class CloudSyncSentService extends Context.Service<CloudSyncSentService>()('@budgie/cloud-sync/CloudSyncSentService', {
    make: Effect.gen(function* () {
        const stateStore = yield* CloudSyncStateStore;
        const uploadService = yield* SyncUploadService;
        const applyService = yield* SyncApplyService;
        const pendingRepository = yield* SyncPendingRepository;
        const automationService = yield* SyncAutomationService;
        const identityRepository = yield* SyncIdentityRepository;
        const state = yield* CloudSyncSessionState;
        const ownService = yield* CloudSyncOwnService;
        const switchService = yield* CloudSyncSwitchService;
        const drainService = yield* CloudSyncDrainService;
        const engineService = yield* CloudSyncEngineService;
        const householdService = yield* CloudSyncHouseholdService;
        const uploadLowWaterMark = 50;
        const { lockedBatch, patch } = state;
        const { drainUnlocked, storeSideRecord } = drainService;

        const isHouseholdLossCode = (code: ICloudErrorCode): boolean =>
            code === ICloudErrorCode.ZONE_NOT_FOUND ||
            code === ICloudErrorCode.USER_DELETED_ZONE ||
            code === ICloudErrorCode.PERMISSION_FAILURE ||
            code === ICloudErrorCode.ENCRYPTED_DATA_RESET;

        const acknowledgeComplete = Effect.fnUntraced(function* (itemKeys: ReadonlySet<string>) {
            const complete = [...itemKeys].flatMap(itemKey => {
                const item = state.pushed.get(itemKey);
                const isComplete =
                    isDefined(item) &&
                    item.records.every(record => item.savedSystemFields.has(buildCloudSyncKey(record.zone, record.recordName))) &&
                    item.deleteTargets.every(target => item.deletedKeys.has(buildCloudSyncKey(target.zone, target.recordName)));

                return isComplete ? [item] : [];
            });

            if (isNotEmptyArray(complete)) {
                yield* uploadService.acknowledge(
                    complete.map(item => ({
                        syncZone: item.syncZone,
                        syncId: item.syncId,
                        syncRevision: item.syncRevision,
                        sentRecords: item.records.map(record => ({
                            record,
                            systemFields: item.savedSystemFields.get(buildCloudSyncKey(record.zone, record.recordName)) ?? null
                        })),
                        deletedTargets: item.deleteTargets
                    }))
                );
                complete.forEach(item => {
                    state.dropItem(buildCloudSyncKey(item.syncZone, item.syncId));
                });
            }
        });

        const isGenericFailure = (code: ICloudErrorCode) =>
            !state.isErrorCode(code) || code === ICloudErrorCode.UNKNOWN || code === ICloudErrorCode.BATCH_REQUEST_FAILED;

        const batchRecoveryByZone = (event: ICloudSentChangesEvent) => {
            const recovery = new Map<string, boolean>();

            for (const failure of [...event.failedSaves, ...event.failedDeletes]) {
                const label = state.labelOf(failure);

                if (isDefined(label) && failure.code !== ICloudErrorCode.BATCH_REQUEST_FAILED) {
                    const canRecover =
                        state.isErrorCode(failure.code) &&
                        (failure.isRetried ||
                            failure.code === ICloudErrorCode.UNKNOWN_ITEM ||
                            (failure.code === ICloudErrorCode.SERVER_RECORD_CHANGED &&
                                'serverRecord' in failure &&
                                isDefined(failure.serverRecord)));

                    recovery.set(label, recovery.get(label) !== false && canRecover);
                }
            }

            return recovery;
        };

        const markFailed = Effect.fnUntraced(function* (itemKey: string, code: ICloudErrorCode, isBatchRecovering: boolean) {
            const current = yield* Ref.get(state.session);

            if (isBatchRecovering && !isDefined(current.blocked) && state.quotaKeys.size === 0) {
                return;
            }

            state.failedKeys.add(itemKey);
            if (code === ICloudErrorCode.QUOTA_EXCEEDED) {
                state.quotaKeys.add(itemKey);
                yield* patch({ isQuotaExceeded: true });
            } else if (
                code !== ICloudErrorCode.UNKNOWN_ITEM &&
                !(isGenericFailure(code) && (isDefined(current.blocked) || state.quotaKeys.size > 0))
            ) {
                yield* patch(state.failurePatch(CloudSyncStageEnum.SEND, code));
            }
        });

        const handleFailure = Effect.fnUntraced(function* (
            failure: Omit<ICloudFailedSave, 'recordType' | 'serverRecord'> & Partial<Pick<ICloudFailedSave, 'recordType' | 'serverRecord'>>,
            batchRecovery: ReadonlyMap<string, boolean>
        ) {
            const label = state.labelOf(failure);

            if (!isDefined(label) || failure.isRetried) {
                return null;
            }

            const recordKey = buildCloudSyncKey(label, failure.recordName);
            const isSideRecord = isDefined(failure.recordType) && isCloudSyncSideRecordType(failure.recordType);

            state.sidePending.delete(recordKey);

            if (label === HOUSEHOLD_SYNC_ZONE && isHouseholdLossCode(failure.code)) {
                yield* householdService.endHouseholdUnlocked(state.householdEndMode());

                return null;
            }

            if (failure.code === ICloudErrorCode.ZONE_NOT_FOUND || failure.code === ICloudErrorCode.ENCRYPTED_DATA_RESET) {
                yield* engineService.recoverZoneUnlocked();

                return null;
            }

            if (state.isSwitched() && !isSideRecord) {
                return null;
            }

            const serverRecord = failure.code === ICloudErrorCode.SERVER_RECORD_CHANGED ? failure.serverRecord : null;

            if (isDefined(serverRecord) && isSideRecord) {
                yield* storeSideRecord(toCloudSyncEnvelope(serverRecord, label), serverRecord.systemFields);

                if ((yield* Ref.get(state.session)).isAwaitingMeta) {
                    yield* engineService.stopEngineUnlocked();
                    yield* engineService.reconfigureUnlocked();
                }

                return null;
            }

            const conflictResult = isDefined(serverRecord)
                ? yield* applyService.resolveConflict({
                      record: toCloudSyncEnvelope(serverRecord, label),
                      systemFields: serverRecord.systemFields
                  })
                : null;

            if (isDefined(conflictResult)) {
                yield* state.trackPausedZones(conflictResult.pausedZones);
            }

            if (failure.recordType === CLOUD_SYNC_RECORDS.metaRecordType && (yield* Ref.get(state.session)).isAwaitingMeta) {
                yield* engineService.stopEngineUnlocked(
                    failure.code === ICloudErrorCode.QUOTA_EXCEEDED
                        ? { isQuotaExceeded: true }
                        : state.failurePatch(CloudSyncStageEnum.SEND, failure.code)
                );

                return conflictResult;
            }

            const itemKey = state.itemKeyByRecordKey.get(recordKey);

            if (isDefined(itemKey)) {
                state.dropItem(itemKey);

                if (failure.code !== ICloudErrorCode.SERVER_RECORD_CHANGED || !isDefined(failure.serverRecord)) {
                    yield* markFailed(
                        itemKey,
                        failure.code,
                        failure.code === ICloudErrorCode.BATCH_REQUEST_FAILED && batchRecovery.get(label) === true
                    );
                }
            }

            return conflictResult;
        });

        const advanceSwitch = Effect.fnUntraced(function* (event: ICloudSentChangesEvent) {
            const failure = event.failedSaves.find(({ zoneName }) => zoneName === CLOUD_SYNC_RECORDS.switchZoneName);
            const isSaved = event.savedRecords.some(({ zoneName }) => zoneName === CLOUD_SYNC_RECORDS.switchZoneName);

            if (failure?.isRetried === true) {
                return;
            }

            if (isSaved || isDefined(failure)) {
                yield* patch({ isSwitchSaving: false });
            }

            if (isDefined(failure) && failure.code !== ICloudErrorCode.SERVER_RECORD_CHANGED) {
                yield* patch(
                    failure.code === ICloudErrorCode.QUOTA_EXCEEDED
                        ? { isQuotaExceeded: true }
                        : state.failurePatch(CloudSyncStageEnum.SEND, failure.code)
                );
            } else if (isDefined((yield* Ref.get(state.session)).attemptZoneName)) {
                yield* switchService.advanceUnlocked();
            }
        });

        return {
            handleSentChanges: Effect.fn('CloudSyncSentService.handleSentChanges')(function* (event: ICloudSentChangesEvent) {
                const touched = new Set<string>();
                const settledKeys: { readonly syncZone: string; readonly syncId: string }[] = [];

                for (const saved of event.savedRecords) {
                    const label = state.labelOf(saved);

                    if (isDefined(label)) {
                        const recordKey = buildCloudSyncKey(label, saved.recordName);
                        const sideEnvelope = state.sidePending.get(recordKey);

                        if (isDefined(sideEnvelope)) {
                            state.sidePending.delete(recordKey);
                            yield* storeSideRecord(sideEnvelope, saved.systemFields);

                            if (saved.recordType === CLOUD_SYNC_RECORDS.metaRecordType) {
                                const lineageId = yield* identityRepository.ensureLineageId();

                                yield* stateStore.update({ resolvedLineageId: lineageId });
                                yield* Ref.update(state.session, current => ({ ...current, isAwaitingMeta: false }));
                            }
                        } else {
                            const itemKey = state.itemKeyByRecordKey.get(recordKey);

                            if (isDefined(itemKey)) {
                                state.pushed.get(itemKey)?.savedSystemFields.set(recordKey, saved.systemFields);
                                touched.add(itemKey);
                                settledKeys.push({ syncZone: label, syncId: saved.recordName });
                            }
                        }
                    }
                }

                const deletedIds = [
                    ...event.deletedRecords,
                    ...event.failedDeletes.filter(failed => failed.code === ICloudErrorCode.UNKNOWN_ITEM)
                ];

                for (const deleted of deletedIds) {
                    const label = state.labelOf(deleted);
                    const recordKey = isDefined(label) ? buildCloudSyncKey(label, deleted.recordName) : null;
                    const itemKey = isDefined(recordKey) ? state.itemKeyByRecordKey.get(recordKey) : void 0;

                    if (isDefined(label) && isDefined(recordKey) && isDefined(itemKey)) {
                        state.pushed.get(itemKey)?.deletedKeys.add(recordKey);
                        touched.add(itemKey);
                        settledKeys.push({ syncZone: label, syncId: deleted.recordName });
                    }
                }

                const pendingRemoval = yield* Effect.exit(pendingRepository.removePendingBatch(settledKeys));

                const failures = [
                    ...event.failedSaves,
                    ...event.failedDeletes.filter(failure => failure.code !== ICloudErrorCode.UNKNOWN_ITEM)
                ];

                failures.sort((left, right) => Number(isGenericFailure(left.code)) - Number(isGenericFailure(right.code)));

                const batchRecovery = batchRecoveryByZone(event);
                const conflictResults = yield* Effect.forEach(failures, failure => handleFailure(failure, batchRecovery));
                const ownResult = state.isSwitched() ? yield* ownService.settle(event) : null;
                const [firstConflictResult, ...otherConflictResults] = [...conflictResults, ownResult].filter(isDefined);

                const acknowledgement = yield* Effect.exit(Effect.andThen(pendingRemoval, acknowledgeComplete(touched)));

                if (isDefined(firstConflictResult)) {
                    yield* automateSyncApplyResult(
                        state,
                        automationService,
                        otherConflictResults.reduce(mergeSyncApplyResults, firstConflictResult)
                    );
                }

                yield* acknowledgement;

                if (isNotEmptyArray(event.savedRecords) && state.quotaKeys.size === 0) {
                    yield* Ref.update(state.session, current => ({ ...current, isQuotaExceeded: false }));
                }

                yield* Effect.ensuring(state.pushed.size <= uploadLowWaterMark ? drainUnlocked() : Effect.void, state.publish);
                yield* advanceSwitch(event);
            }, lockedBatch)
        };
    })
}) {
    static readonly layer = Layer.effect(CloudSyncSentService, CloudSyncSentService.make).pipe(
        Layer.provide([
            cloudSyncDomainLayer,
            SyncPendingRepository.layer,
            CloudSyncSessionState.layer,
            CloudSyncDrainService.layer,
            CloudSyncEngineService.layer,
            CloudSyncHouseholdService.layer,
            CloudSyncOwnService.layer,
            CloudSyncSwitchService.layer
        ])
    );
}
