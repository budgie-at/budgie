import {
    Db,
    HOUSEHOLD_SYNC_ZONE,
    PERSONAL_SYNC_ZONE,
    SettingsRepository,
    SyncDatabaseScopeEnum,
    SyncIdentityRepository,
    SyncResetRepository,
    SyncZoneRegistryRepository
} from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';
import * as Ref from 'effect/Ref';
import * as Schema from 'effect/Schema';

import { isDefined, isNotEmptyArray, isString } from '@rnw-community/shared';

import { SyncPendingRepository } from '../../apply/repository/sync-pending.repository';
import { SyncApplyService } from '../../apply/service/sync-apply.service';
import { SyncAutomationService } from '../../automation/service/sync-automation.service';
import { SYNC_RECORD_SCHEMA_VERSION } from '../../mapping/constant/sync-record-schema-version.constant';
import { SyncOutboxRepository } from '../../outbox/repository/sync-outbox.repository';
import { SyncFamilyCopyService } from '../../own/service/sync-family-copy.service';
import { SyncRestoreReconciliationService } from '../../reconciliation/service/sync-restore-reconciliation.service';
import { ICloudAccountChangeType } from '../../transport/enum/icloud-account-change-type.enum';
import { ICloudAccountStatusEnum } from '../../transport/enum/icloud-account-status.enum';
import { ICloudErrorCode } from '../../transport/enum/icloud-error-code.enum';
import { ICloudSyncScope } from '../../transport/enum/icloud-sync-scope.enum';
import { ICloudZoneChangeReason } from '../../transport/enum/icloud-zone-change-reason.enum';
import { CLOUD_SYNC_RECORDS } from '../constant/cloud-sync-records.constant';
import { CloudSyncErrorReasonEnum } from '../enum/cloud-sync-error-reason.enum';
import { CloudSyncLineageChoiceEnum } from '../enum/cloud-sync-lineage-choice.enum';
import { CloudSyncLineageDecisionEnum } from '../enum/cloud-sync-lineage-decision.enum';
import { CloudSyncRestorePhaseEnum } from '../enum/cloud-sync-restore-phase.enum';
import { CloudSyncStageEnum } from '../enum/cloud-sync-stage.enum';
import { CloudSyncStatusEnum } from '../enum/cloud-sync-status.enum';
import { cloudSyncDomainLayer } from '../layer/cloud-sync-domain.layer';
import { CloudSyncHost } from '../port/cloud-sync-host.port';
import { CloudSyncSafetyCopy } from '../port/cloud-sync-safety-copy.port';
import { CloudSyncStateStore } from '../port/cloud-sync-state-store.port';
import { CloudSyncTransport } from '../port/cloud-sync-transport.port';
import { automateSyncApplyResult } from '../utils/automate-sync-apply-result.util';
import { isZoneGone } from '../utils/is-zone-gone.util';

import { CloudSyncDrainService } from './cloud-sync-drain.service';
import { CloudSyncHouseholdService } from './cloud-sync-household.service';
import { CloudSyncOwnService } from './cloud-sync-own.service';
import { CloudSyncSessionState } from './cloud-sync-session-state.service';

import type { SyncStoredDocInterface } from '../../own/interface/sync-stored-doc.interface';
import type { ICloudAccountChangeEvent } from '../../transport/interface/icloud-account-change-event.interface';
import type { ICloudZoneChangeEvent } from '../../transport/interface/icloud-zone-change-event.interface';
import type { CloudSyncStateInterface } from '../interface/cloud-sync-state.interface';

export class CloudSyncEngineService extends Context.Service<CloudSyncEngineService>()('@budgie/cloud-sync/CloudSyncEngineService', {
    make: Effect.gen(function* () {
        const transport = yield* CloudSyncTransport;
        const stateStore = yield* CloudSyncStateStore;
        const safetyCopy = yield* CloudSyncSafetyCopy;
        const host = yield* CloudSyncHost;
        const settingsRepository = yield* SettingsRepository;
        const applyService = yield* SyncApplyService;
        const automationService = yield* SyncAutomationService;
        const outboxRepository = yield* SyncOutboxRepository;
        const identityRepository = yield* SyncIdentityRepository;
        const resetRepository = yield* SyncResetRepository;
        const reconciliationService = yield* SyncRestoreReconciliationService;
        const pendingRepository = yield* SyncPendingRepository;
        const zoneRegistryRepository = yield* SyncZoneRegistryRepository;
        const familyCopyService = yield* SyncFamilyCopyService;
        const state = yield* CloudSyncSessionState;
        const ownService = yield* CloudSyncOwnService;
        const drainService = yield* CloudSyncDrainService;
        const householdService = yield* CloudSyncHouseholdService;
        const scope = ICloudSyncScope.PRIVATE;
        const MetaFieldsSchema = Schema.Struct({ lineageId: Schema.String });
        const { locked, lockedBatch, patch, refreshZones } = state;
        const { drainUnlocked, pushSideRecord, stopEngineUnlocked, triggerSyncNow } = drainService;
        const { endHouseholdUnlocked, startSharedEngineUnlocked, discoverHouseholdUnlocked } = householdService;

        const readZoneLineage = Effect.fnUntraced(function* (readSwitch: ReturnType<typeof ownService.readSwitch>) {
            const switched = yield* readSwitch;

            if (isDefined(switched)) {
                return Option.some(switched.lineageId);
            }

            const meta = yield* ownService.findRecord(scope, CLOUD_SYNC_RECORDS.personalZoneName, CLOUD_SYNC_RECORDS.metaRecordName);

            return isDefined(meta)
                ? Option.map(Schema.decodeUnknownOption(MetaFieldsSchema)(meta.encryptedFields), ({ lineageId }) => lineageId)
                : Option.none<string>();
        });

        const decideLineage = Effect.fnUntraced(function* (readSwitch: ReturnType<typeof ownService.readSwitch>) {
            const stored = yield* stateStore.read;
            const localLineageId = yield* identityRepository.ensureLineageId();

            if (stored.resolvedLineageId === localLineageId) {
                return CloudSyncLineageDecisionEnum.JOIN;
            }

            const zoneLineageId = yield* readZoneLineage(readSwitch);

            if (Option.isNone(zoneLineageId)) {
                return CloudSyncLineageDecisionEnum.WRITE_META;
            }

            if (zoneLineageId.value === localLineageId) {
                yield* stateStore.update({ resolvedLineageId: localLineageId });

                return CloudSyncLineageDecisionEnum.JOIN;
            }

            if (yield* identityRepository.hasUserData()) {
                return CloudSyncLineageDecisionEnum.CONFLICT;
            }

            yield* identityRepository.adoptLineageId(zoneLineageId.value);
            yield* stateStore.update({ resolvedLineageId: zoneLineageId.value });

            return CloudSyncLineageDecisionEnum.JOIN;
        });

        const pauseForOtherAccountUnlocked = Effect.fnUntraced(function* () {
            yield* stopEngineUnlocked();
            yield* settingsRepository.update({ cloudUserRecordName: null });
            yield* patch({ blocked: CloudSyncStatusEnum.PAUSED_OTHER_ACCOUNT });
        });

        const loseZoneUnlocked = Effect.fnUntraced(function* (forgotten: Partial<CloudSyncStateInterface> = {}) {
            yield* stateStore.update({
                ...forgotten,
                stateSerialization: null,
                sharedStateSerialization: null,
                householdOwnerDisplayName: null
            });
            yield* Db.transaction(
                Effect.gen(function* () {
                    yield* familyCopyService.forget();
                    yield* resetRepository.clearPendingWork();
                    yield* zoneRegistryRepository.remove(HOUSEHOLD_SYNC_ZONE);
                    yield* zoneRegistryRepository.remove(state.attemptLabel);
                    yield* state.registerPrivateZone(PERSONAL_SYNC_ZONE, CLOUD_SYNC_RECORDS.lostZoneName);
                })
            );
            yield* refreshZones();
        });

        const forgetNewerRecords = Effect.fnUntraced(function* () {
            yield* pendingRepository.removePendingOfType(CLOUD_SYNC_RECORDS.docRecordType);

            if (state.zones.get(HOUSEHOLD_SYNC_ZONE)?.zoneName === CLOUD_SYNC_RECORDS.familyZoneName) {
                yield* zoneRegistryRepository.remove(HOUSEHOLD_SYNC_ZONE);
                yield* refreshZones();
            }
        });

        const prepareOldZones = Effect.fnUntraced(function* () {
            yield* forgetNewerRecords();
            yield* applyService.resume().pipe(Effect.flatMap(resumed => automateSyncApplyResult(state, automationService, resumed)));
            yield* transport.ensureZone(scope, CLOUD_SYNC_RECORDS.personalZoneName);

            for (const zone of state.zones.values()) {
                if (zone.databaseScope === SyncDatabaseScopeEnum.PRIVATE && zone.zoneName !== CLOUD_SYNC_RECORDS.personalZoneName) {
                    yield* transport.ensureZone(scope, zone.zoneName);
                }
            }
        });

        const findDownload = Effect.fnUntraced(function* (readSwitch: ReturnType<typeof ownService.readSwitch>) {
            if (state.isOwnZoneReady() || (yield* Ref.get(state.session)).isSwitchStopped) {
                return null;
            }

            const switched = yield* readSwitch;

            if (switched?.isDone !== true) {
                return null;
            }

            const names = yield* ownService.findDocNames(switched.zone);

            return isDefined(names) ? { zoneName: switched.zone, records: new Map<string, SyncStoredDocInterface>() } : null;
        });

        const startEngineUnlocked = Effect.fnUntraced(function* (userRecordName: string) {
            const stored = yield* stateStore.read;

            if (isDefined(stored.boundUserRecordName) && stored.boundUserRecordName !== userRecordName) {
                yield* pauseForOtherAccountUnlocked();

                return;
            }

            if (!isDefined(stored.boundUserRecordName)) {
                yield* stateStore.update({ boundUserRecordName: userRecordName });
            }

            const settings = yield* settingsRepository.find;

            if (settings?.cloudUserRecordName !== userRecordName) {
                yield* settingsRepository.update({ cloudUserRecordName: userRecordName });
            }

            yield* refreshZones();

            const isRestoring = stored.restorePhase !== CloudSyncRestorePhaseEnum.NONE;

            if (state.isOwnZoneReady() && isRestoring) {
                yield* loseZoneUnlocked();
            }

            yield* householdService.refreshPrivateOwnerName();

            const readSwitch = yield* Effect.cached(ownService.readSwitch());
            const download = yield* findDownload(readSwitch);
            const isOldSync = !state.isSwitched() && !isDefined(download);

            yield* Ref.set(state.download, download);

            if (isOldSync) {
                yield* prepareOldZones();
            }

            const decision = yield* decideLineage(readSwitch);

            if (decision === CloudSyncLineageDecisionEnum.CONFLICT) {
                yield* stopEngineUnlocked();
                yield* patch({ blocked: CloudSyncStatusEnum.LINEAGE_CONFLICT });

                return;
            }

            const isWritingMeta = isOldSync && decision === CloudSyncLineageDecisionEnum.WRITE_META;
            const isReconciling = isOldSync && isRestoring && decision === CloudSyncLineageDecisionEnum.JOIN;
            const stateSerialization = isRestoring || isDefined(download) ? null : stored.stateSerialization;

            if (isReconciling && !state.zones.has(HOUSEHOLD_SYNC_ZONE)) {
                yield* householdService.discoverForRestore;
            }

            if (isOldSync && isRestoring) {
                yield* reconciliationService.prepare(stored.restorePhase === CloudSyncRestorePhaseEnum.PENDING, isWritingMeta);
                yield* stateStore.update({
                    stateSerialization: null,
                    restorePhase: isWritingMeta ? CloudSyncRestorePhaseEnum.NONE : CloudSyncRestorePhaseEnum.FETCHING
                });
            }

            if (isWritingMeta) {
                yield* outboxRepository.enqueueAll(PERSONAL_SYNC_ZONE);
            }

            state.engineRuns.set(scope, {});
            const startedFrom = yield* transport.startSync(scope, stateSerialization).pipe(
                Effect.as(stateSerialization),
                Effect.catchTag('CloudSyncTransportError', error =>
                    error.code === ICloudErrorCode.INVALID_STATE
                        ? stateStore
                              .update({ stateSerialization: null })
                              .pipe(Effect.andThen(transport.startSync(scope, null)), Effect.as(null))
                        : Effect.fail(error)
                )
            );
            yield* patch({
                isEngineRunning: true,
                isAwaitingMeta: isWritingMeta,
                isReconciling,
                isHouseholdReconciling: isReconciling && state.zones.has(HOUSEHOLD_SYNC_ZONE),
                blocked: null,
                isInitialFetchComplete: isDefined(startedFrom)
            });
            yield* applyService.findPausedZones.pipe(Effect.flatMap(state.trackPausedZones));

            if (isWritingMeta) {
                yield* pushSideRecord(
                    CLOUD_SYNC_RECORDS.metaRecordType,
                    CLOUD_SYNC_RECORDS.metaRecordName,
                    {
                        lineageId: yield* identityRepository.ensureLineageId()
                    },
                    SYNC_RECORD_SCHEMA_VERSION
                );
            } else {
                yield* drainUnlocked();
            }

            yield* triggerSyncNow(scope);

            if (!isDefined(download)) {
                yield* startSharedEngineUnlocked(isRestoring);
            }
        });

        const reconfigureUnlocked = Effect.fnUntraced(
            function* () {
                const settings = yield* settingsRepository.getSettings();

                if (!settings.cloudSyncEnabled) {
                    yield* stopEngineUnlocked();
                    yield* patch({ blocked: null });

                    return;
                }

                if ((yield* identityRepository.countMissing()) > 0) {
                    return;
                }

                const account = yield* transport.getAccountStatus;

                if (account.status !== ICloudAccountStatusEnum.AVAILABLE) {
                    yield* stopEngineUnlocked();
                    yield* patch({ blocked: CloudSyncStatusEnum.PAUSED_SIGNED_OUT });

                    return;
                }

                if (!isString(account.userRecordName)) {
                    yield* patch({ blocked: CloudSyncStatusEnum.ERROR, errorReason: CloudSyncErrorReasonEnum.ACCOUNT_NEEDS_ATTENTION });

                    return;
                }

                const stored = yield* stateStore.read;
                const current = yield* Ref.get(state.session);

                if (current.isEngineRunning && stored.boundUserRecordName === account.userRecordName) {
                    return;
                }

                yield* startEngineUnlocked(account.userRecordName);
            },
            effect =>
                effect.pipe(
                    Effect.catchTags({
                        CloudSyncTransportError: error =>
                            stopEngineUnlocked(
                                error.code === ICloudErrorCode.ACCOUNT_UNAVAILABLE
                                    ? { blocked: CloudSyncStatusEnum.PAUSED_SIGNED_OUT }
                                    : state.failurePatch(CloudSyncStageEnum.START, error.code)
                            )
                    })
                )
        );

        const forgetZoneUnlocked = Effect.fnUntraced(function* () {
            const forgotten = { stateSerialization: null, resolvedLineageId: null, restorePhase: CloudSyncRestorePhaseEnum.NONE };

            if (state.isSwitched()) {
                yield* loseZoneUnlocked(forgotten);
            } else {
                yield* reconciliationService.prepare((yield* stateStore.read).restorePhase === CloudSyncRestorePhaseEnum.PENDING, true);
                yield* stateStore.update(forgotten);
                yield* outboxRepository.enqueueAll(PERSONAL_SYNC_ZONE);
            }
        });

        const recoverZoneUnlocked = Effect.fnUntraced(function* () {
            yield* stopEngineUnlocked();
            yield* forgetZoneUnlocked();
            yield* reconfigureUnlocked();
        });

        const useCloudData = Effect.fnUntraced(function* () {
            yield* safetyCopy.create;
            yield* stopEngineUnlocked();

            const zoneLineageId = yield* readZoneLineage(ownService.readSwitch());

            if (Option.isNone(zoneLineageId)) {
                return;
            }

            yield* resetRepository.clearSyncedData();
            yield* zoneRegistryRepository.remove(PERSONAL_SYNC_ZONE);
            yield* settingsRepository.update({
                isOnboardingCompleted: true,
                cloudSyncEnabled: true,
                ...((yield* stateStore.read).restorePhase === CloudSyncRestorePhaseEnum.PENDING && { householdShareEverything: false })
            });
            yield* identityRepository.adoptLineageId(zoneLineageId.value);
            yield* stateStore.update({
                stateSerialization: null,
                sharedStateSerialization: null,
                resolvedLineageId: zoneLineageId.value,
                restorePhase: CloudSyncRestorePhaseEnum.NONE
            });
            yield* patch({ blocked: null, fetchedRecordCount: 0, isInitialFetchComplete: false });
            yield* reconfigureUnlocked();
        });

        const deleteOwnZone = (zoneName: string) =>
            transport.deleteZone(scope, zoneName).pipe(Effect.catchIf(isZoneGone, () => Effect.void));

        const keepThisDevice = Effect.fnUntraced(function* () {
            yield* safetyCopy.create;
            yield* stopEngineUnlocked();

            const switched = yield* ownService.readSwitch();

            if (isDefined(switched)) {
                yield* deleteOwnZone(switched.zone);
                yield* deleteOwnZone(CLOUD_SYNC_RECORDS.switchZoneName);
            }

            yield* deleteOwnZone(CLOUD_SYNC_RECORDS.personalZoneName);
            yield* forgetZoneUnlocked();
            yield* patch({ blocked: null, fetchedRecordCount: 0, isInitialFetchComplete: false });
            yield* reconfigureUnlocked();
        });

        return {
            stopEngineUnlocked,
            restartUnlocked: Effect.andThen(stopEngineUnlocked(), reconfigureUnlocked()),
            reconfigureUnlocked,
            recoverZoneUnlocked,
            loseZoneUnlocked,
            reconfigure: locked(reconfigureUnlocked()),
            resolveLineageConflict: Effect.fn('CloudSyncEngineService.resolveLineageConflict')(function* (
                choice: CloudSyncLineageChoiceEnum
            ) {
                yield* choice === CloudSyncLineageChoiceEnum.USE_ICLOUD_DATA ? useCloudData() : keepThisDevice();
                yield* discoverHouseholdUnlocked();
                yield* host.bumpHouseholdRefresh;
            }, locked),
            handleAccountChange: Effect.fn('CloudSyncEngineService.handleAccountChange')(function* (event: ICloudAccountChangeEvent) {
                if (event.scope === ICloudSyncScope.SHARED) {
                    return;
                }

                yield* host.bumpAccountRefresh;

                const stored = yield* stateStore.read;
                const current = yield* Ref.get(state.session);

                if (event.changeType === ICloudAccountChangeType.SIGN_OUT) {
                    yield* stopEngineUnlocked();
                    yield* patch({ blocked: CloudSyncStatusEnum.PAUSED_SIGNED_OUT });
                } else if (isDefined(stored.boundUserRecordName) && event.currentUserRecordName !== stored.boundUserRecordName) {
                    yield* pauseForOtherAccountUnlocked();
                } else if (!(current.isEngineRunning && event.changeType === ICloudAccountChangeType.SIGN_IN)) {
                    yield* stopEngineUnlocked();
                    yield* stateStore.update({ stateSerialization: null });
                    yield* patch({ blocked: null });
                    yield* reconfigureUnlocked();
                }
            }, lockedBatch),
            handleZoneChange: Effect.fn('CloudSyncEngineService.handleZoneChange')(function* (event: ICloudZoneChangeEvent) {
                const personalDeletions = event.deleted.filter(zone => state.labelOf(zone) === PERSONAL_SYNC_ZONE);
                const householdDeletions = event.deleted.filter(zone => state.labelOf(zone) === HOUSEHOLD_SYNC_ZONE);

                if (personalDeletions.some(zone => zone.reason === ICloudZoneChangeReason.ENCRYPTED_DATA_RESET)) {
                    yield* recoverZoneUnlocked();
                } else if (isNotEmptyArray(personalDeletions)) {
                    yield* stopEngineUnlocked();
                    const disableSync = settingsRepository.update({ cloudSyncEnabled: false });
                    if (state.isSwitched()) {
                        yield* disableSync;
                        yield* forgetZoneUnlocked();
                    } else {
                        yield* Db.transaction(Effect.andThen(resetRepository.clearMovedEntries, disableSync));
                    }
                }

                if (isNotEmptyArray(householdDeletions)) {
                    yield* endHouseholdUnlocked(state.householdEndMode());
                    yield* discoverHouseholdUnlocked();
                }
            }, lockedBatch)
        };
    })
}) {
    static readonly layer = Layer.effect(CloudSyncEngineService, CloudSyncEngineService.make).pipe(
        Layer.provide([
            cloudSyncDomainLayer,
            SyncPendingRepository.layer,
            CloudSyncSessionState.layer,
            CloudSyncOwnService.layer,
            CloudSyncDrainService.layer,
            CloudSyncHouseholdService.layer
        ])
    );
}
