import { HOUSEHOLD_SYNC_ZONE, PERSONAL_SYNC_ZONE, SyncDatabaseScopeEnum, SyncRecordRepository, SyncZoneRoleEnum } from '@budgie/contracts';
import * as Clock from 'effect/Clock';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';
import * as Ref from 'effect/Ref';

import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import { SyncApplyService } from '../../apply/service/sync-apply.service';
import { SyncAutomationService } from '../../automation/service/sync-automation.service';
import { HouseholdEndModeEnum } from '../../household/enum/household-end-mode.enum';
import { SyncRestoreReconciliationService } from '../../reconciliation/service/sync-restore-reconciliation.service';
import { ICloudSyncScope } from '../../transport/enum/icloud-sync-scope.enum';
import { CLOUD_SYNC_RECORDS } from '../constant/cloud-sync-records.constant';
import { CloudSyncStatusEnum } from '../enum/cloud-sync-status.enum';
import { cloudSyncDomainLayer } from '../layer/cloud-sync-domain.layer';
import { CloudSyncHost } from '../port/cloud-sync-host.port';
import { CloudSyncStateStore } from '../port/cloud-sync-state-store.port';
import { CloudSyncTransport } from '../port/cloud-sync-transport.port';
import { automateSyncApplyResult } from '../utils/automate-sync-apply-result.util';
import { isCloudSyncSideRecordType } from '../utils/is-cloud-sync-side-record-type.util';
import { mergeSyncApplyResults } from '../utils/merge-sync-apply-results.util';
import { toCloudSyncEnvelope } from '../utils/to-cloud-sync-envelope.util';

import { BankOwnershipService } from './bank-ownership.service';
import { CloudSyncDrainService } from './cloud-sync-drain.service';
import { CloudSyncHouseholdService } from './cloud-sync-household.service';
import { CloudSyncSessionState } from './cloud-sync-session-state.service';

import type { SyncApplyBatchInterface } from '../../apply/interface/sync-apply-batch.interface';
import type { SyncApplyResultInterface } from '../../apply/interface/sync-apply-result.interface';
import type { SyncIncomingDeletionInterface } from '../../apply/interface/sync-incoming-deletion.interface';
import type { SyncIncomingRecordInterface } from '../../apply/interface/sync-incoming-record.interface';
import type { ICloudFetchedChangesEvent } from '../../transport/interface/icloud-fetched-changes-event.interface';
import type { ICloudScopedEvent } from '../../transport/interface/icloud-scoped-event.interface';
import type { ICloudStateSerializationEvent } from '../../transport/interface/icloud-state-serialization-event.interface';

export class CloudSyncFetchService extends Context.Service<CloudSyncFetchService>()('@budgie/cloud-sync/CloudSyncFetchService', {
    make: Effect.gen(function* () {
        const transport = yield* CloudSyncTransport;
        const stateStore = yield* CloudSyncStateStore;
        const host = yield* CloudSyncHost;
        const applyService = yield* SyncApplyService;
        const recordRepository = yield* SyncRecordRepository;
        const reconciliationService = yield* SyncRestoreReconciliationService;
        const bankOwnershipService = yield* BankOwnershipService;
        const automationService = yield* SyncAutomationService;
        const state = yield* CloudSyncSessionState;
        const drainService = yield* CloudSyncDrainService;
        const householdService = yield* CloudSyncHouseholdService;
        const scope = ICloudSyncScope.PRIVATE;
        const { locked, lockedBatch, patch } = state;
        const { drainUnlocked, storeSideRecord, triggerSyncNow } = drainService;
        const isFetchingPrivateRef = yield* Ref.make(false);
        const pendingAutomationRef = yield* Ref.make<SyncApplyResultInterface | null>(null);
        const pendingPrivateStateSerializationRef = yield* Ref.make<string | null>(null);

        const automate = (result: SyncApplyResultInterface) => automateSyncApplyResult(state, automationService, result);

        const flushPendingAutomation = Effect.fnUntraced(function* () {
            const pending = yield* Ref.getAndSet(pendingAutomationRef, null);

            if (isDefined(pending)) {
                yield* automate(pending).pipe(
                    Effect.onError(() => Ref.set(pendingPrivateStateSerializationRef, null)),
                    Effect.ensuring(Ref.set(isFetchingPrivateRef, false))
                );
            } else {
                yield* Ref.set(isFetchingPrivateRef, false);
            }
        });

        const reconcileZone = Effect.fnUntraced(function* (syncZone: string, inventoryScope: ICloudSyncScope, zoneName: string) {
            const inventory = yield* transport.fetchZoneInventory(inventoryScope, zoneName).pipe(Effect.option);

            if (Option.isNone(inventory)) {
                return false;
            }

            const results = yield* reconciliationService.complete(syncZone, new Set(inventory.value.map(({ recordName }) => recordName)));

            for (const result of results) {
                yield* automate(result);
            }

            return true;
        });

        const findPausedLabels = applyService.findPausedZones.pipe(Effect.map(zones => new Set(zones.map(({ syncZone }) => syncZone))));

        const completeOwnerReconciliation = Effect.fnUntraced(function* (zoneName: string) {
            if (!(yield* householdService.isHouseholdShareActive(zoneName))) {
                yield* transport.deleteZone(scope, zoneName).pipe(Effect.catchTags({ CloudSyncTransportError: () => Effect.void }));
                yield* householdService.endHouseholdUnlocked(HouseholdEndModeEnum.KEEP_PERSONAL_COPY);
            } else if (yield* reconcileZone(HOUSEHOLD_SYNC_ZONE, scope, zoneName)) {
                yield* state.finishHouseholdReconciliation;
            }
        });

        const completeReconciliation = Effect.fnUntraced(function* () {
            const meta = yield* recordRepository.find(PERSONAL_SYNC_ZONE, CLOUD_SYNC_RECORDS.metaRecordName);

            if (!isDefined(meta) || !isDefined(meta.systemFields)) {
                return;
            }

            const pausedLabels = yield* findPausedLabels;

            if ((yield* Ref.get(state.session)).isReconciling) {
                if (
                    pausedLabels.has(PERSONAL_SYNC_ZONE) ||
                    !(yield* reconcileZone(PERSONAL_SYNC_ZONE, scope, CLOUD_SYNC_RECORDS.personalZoneName))
                ) {
                    return;
                }

                yield* patch({ isReconciling: false });
            }

            const household = state.zones.get(HOUSEHOLD_SYNC_ZONE);

            if (!(yield* Ref.get(state.session)).isHouseholdReconciling) {
                yield* state.finishHouseholdReconciliation;
            } else if (isDefined(household) && pausedLabels.size === 0) {
                yield* household.role === SyncZoneRoleEnum.OWNER
                    ? completeOwnerReconciliation(household.zoneName)
                    : triggerSyncNow(ICloudSyncScope.SHARED);
            }
        });

        const applyFetched = Effect.fnUntraced(function* (batch: SyncApplyBatchInterface) {
            const pausedBefore = yield* findPausedLabels;
            const applied = yield* applyService.apply(batch);
            const pausedAfter = new Set(applied.pausedZones.map(({ syncZone }) => syncZone));
            const isPauseEnded = [...pausedBefore].some(label => !pausedAfter.has(label));

            return isPauseEnded && !pausedAfter.has(PERSONAL_SYNC_ZONE)
                ? yield* applyService.resume().pipe(Effect.map(resumed => mergeSyncApplyResults(applied, resumed)))
                : applied;
        });

        const flushOwnerTransferRetries = Effect.fnUntraced(function* () {
            if (state.ownerTransferRetries.size === 0) {
                return;
            }

            yield* applyService.enqueueOwnerTransfers(
                [...state.ownerTransferRetries].flatMap(([linkId, targets]) => [...targets].map(zone => ({ linkId, zone })))
            );
            state.ownerTransferRetries.clear();
        });

        const completeSharedReconciliation = Effect.fnUntraced(function* () {
            const household = state.zones.get(HOUSEHOLD_SYNC_ZONE);

            if (
                household?.databaseScope === SyncDatabaseScopeEnum.SHARED &&
                !(yield* Ref.get(state.session)).isReconciling &&
                (yield* findPausedLabels).size === 0 &&
                (yield* reconcileZone(HOUSEHOLD_SYNC_ZONE, ICloudSyncScope.SHARED, household.zoneName))
            ) {
                yield* state.finishHouseholdReconciliation;
            }
        });

        return {
            handleStateSerialization: Effect.fn('CloudSyncFetchService.handleStateSerialization')(function* (
                event: ICloudStateSerializationEvent
            ) {
                const isBatchFailed = yield* Ref.get(state.isBatchFailed);

                if (isBatchFailed || state.ownerTransferRetries.size > 0) {
                    return;
                }

                if (event.scope === ICloudSyncScope.SHARED) {
                    yield* stateStore.update({ sharedStateSerialization: event.stateSerialization });

                    return;
                }

                const isFetchingPrivate = yield* Ref.get(isFetchingPrivateRef);
                const pendingAutomation = yield* Ref.get(pendingAutomationRef);

                if (isFetchingPrivate || isDefined(pendingAutomation)) {
                    yield* Ref.set(pendingPrivateStateSerializationRef, event.stateSerialization);

                    return;
                }

                yield* stateStore.update({ stateSerialization: event.stateSerialization });
            }, locked),
            handleWillFetch: Effect.fn('CloudSyncFetchService.handleWillFetch')(function* (event: ICloudScopedEvent) {
                if (event.scope === ICloudSyncScope.SHARED) {
                    return;
                }

                yield* Ref.set(pendingPrivateStateSerializationRef, null);
                yield* Ref.set(isFetchingPrivateRef, true);
                yield* patch({ isFetching: true });
            }, locked),
            handleFetchedChanges: Effect.fn('CloudSyncFetchService.handleFetchedChanges')(function* (event: ICloudFetchedChangesEvent) {
                const records: SyncIncomingRecordInterface[] = [];
                const deletions: SyncIncomingDeletionInterface[] = [];

                for (const record of event.records) {
                    const label = state.labelOf(record);

                    if (isDefined(label) && isCloudSyncSideRecordType(record.recordType)) {
                        yield* storeSideRecord(toCloudSyncEnvelope(record, label), record.systemFields);
                    } else if (isDefined(label)) {
                        records.push({ record: toCloudSyncEnvelope(record, label), systemFields: record.systemFields });
                    }
                }

                for (const deletion of event.deletions) {
                    const label = state.labelOf(deletion);

                    if (isDefined(label) && !isCloudSyncSideRecordType(deletion.recordType)) {
                        deletions.push({ recordType: deletion.recordType, recordName: deletion.recordName, zone: label });
                    }
                }

                const result = yield* applyFetched({ records, deletions });

                yield* Ref.update(state.session, current => {
                    const unblocked = current.blocked === CloudSyncStatusEnum.UPDATE_REQUIRED ? null : current.blocked;

                    return {
                        ...current,
                        fetchedRecordCount: current.fetchedRecordCount + event.records.length,
                        blocked: isNotEmptyArray(result.pausedZones) ? CloudSyncStatusEnum.UPDATE_REQUIRED : unblocked
                    };
                });

                if (event.scope === ICloudSyncScope.PRIVATE && (yield* Ref.get(isFetchingPrivateRef))) {
                    yield* state.trackOwnerTransferRetries(result.ownerTransferRetries);
                    yield* Ref.update(pendingAutomationRef, current =>
                        isDefined(current) ? mergeSyncApplyResults(current, result) : result
                    );
                } else {
                    yield* automate(result);
                }

                if (isNotEmptyArray(event.changedShares)) {
                    yield* host.bumpHouseholdRefresh;
                }

                if (isNotEmptyArray(result.reenqueued)) {
                    yield* drainUnlocked();
                }

                yield* state.publish;
            }, lockedBatch),
            handleDidFetch: Effect.fn('CloudSyncFetchService.handleDidFetch')(function* (event: ICloudScopedEvent) {
                const isBatchFailed = yield* Ref.get(state.isBatchFailed);

                if (event.scope === ICloudSyncScope.SHARED) {
                    if (!isBatchFailed) {
                        yield* flushOwnerTransferRetries();

                        if ((yield* Ref.get(state.session)).isHouseholdReconciling) {
                            yield* completeSharedReconciliation();
                        }
                    }

                    yield* drainUnlocked();

                    return;
                }

                yield* flushPendingAutomation();

                const deferredSerialization = yield* Ref.getAndSet(pendingPrivateStateSerializationRef, null);

                if (isBatchFailed) {
                    yield* patch({ isFetching: false });

                    return;
                }

                yield* flushOwnerTransferRetries().pipe(Effect.onError(() => patch({ isFetching: false })));

                if (isDefined(deferredSerialization)) {
                    yield* stateStore.update({ stateSerialization: deferredSerialization });
                }

                yield* patch({
                    isFetching: false,
                    isInitialFetchComplete: true,
                    lastSyncedAt: yield* Clock.currentTimeMillis
                });

                const { isReconciling, isHouseholdReconciling } = yield* Ref.get(state.session);

                if (isReconciling || isHouseholdReconciling) {
                    yield* completeReconciliation();
                }

                for (const quotaKey of state.quotaKeys) {
                    state.failedKeys.delete(quotaKey);
                }

                state.quotaKeys.clear();
                yield* bankOwnershipService.evaluate();
                yield* drainUnlocked();
            }, locked)
        };
    })
}) {
    static readonly layer = Layer.effect(CloudSyncFetchService, CloudSyncFetchService.make).pipe(
        Layer.provide([cloudSyncDomainLayer, CloudSyncSessionState.layer, CloudSyncDrainService.layer, CloudSyncHouseholdService.layer])
    );
}
