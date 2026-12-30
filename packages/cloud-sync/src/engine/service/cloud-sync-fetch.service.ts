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
import { CloudSyncOwnService } from './cloud-sync-own.service';
import { CloudSyncSessionState } from './cloud-sync-session-state.service';
import { CloudSyncSwitchService } from './cloud-sync-switch.service';

import type { SyncApplyResultInterface } from '../../apply/interface/sync-apply-result.interface';
import type { SyncIncomingDeletionInterface } from '../../apply/interface/sync-incoming-deletion.interface';
import type { SyncIncomingRecordInterface } from '../../apply/interface/sync-incoming-record.interface';
import type { ICloudFetchedChangesEvent } from '../../transport/interface/icloud-fetched-changes-event.interface';
import type { ICloudFetchedDeletion } from '../../transport/interface/icloud-fetched-deletion.interface';
import type { ICloudScopedEvent } from '../../transport/interface/icloud-scoped-event.interface';
import type { ICloudStateSerializationEvent } from '../../transport/interface/icloud-state-serialization-event.interface';
import type { CloudSyncDownloadInterface } from '../interface/cloud-sync-download.interface';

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
        const ownService = yield* CloudSyncOwnService;
        const switchService = yield* CloudSyncSwitchService;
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

        const applyAwaited = (fetchedScope: ICloudSyncScope) =>
            applyService.applyAwaited(
                [PERSONAL_SYNC_ZONE, HOUSEHOLD_SYNC_ZONE].filter(zone => state.scopeOf(zone) === fetchedScope),
                automate
            );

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

        const completeOwnerReconciliation = Effect.fnUntraced(function* (zoneName: string) {
            if (!(yield* householdService.isHouseholdShareActive(zoneName))) {
                yield* transport.deleteZone(scope, zoneName).pipe(Effect.catchTags({ CloudSyncTransportError: () => Effect.void }));
                yield* householdService.endHouseholdUnlocked(HouseholdEndModeEnum.KEEP_PERSONAL_COPY);
            } else if (yield* reconcileZone(HOUSEHOLD_SYNC_ZONE, scope, zoneName)) {
                yield* state.finishReconciliation({ isHouseholdReconciling: false });
            }
        });

        const completeReconciliation = Effect.fnUntraced(function* () {
            const meta = yield* recordRepository.find(PERSONAL_SYNC_ZONE, CLOUD_SYNC_RECORDS.metaRecordName);

            if (!isDefined(meta) || !isDefined(meta.systemFields)) {
                return;
            }

            if ((yield* Ref.get(state.session)).isReconciling) {
                if (
                    state.pausedLabels.has(PERSONAL_SYNC_ZONE) ||
                    !(yield* reconcileZone(PERSONAL_SYNC_ZONE, scope, CLOUD_SYNC_RECORDS.personalZoneName))
                ) {
                    return;
                }

                yield* state.finishReconciliation({ isReconciling: false });
            }

            const household = state.zones.get(HOUSEHOLD_SYNC_ZONE);

            if ((yield* Ref.get(state.session)).isHouseholdReconciling && isDefined(household) && state.pausedLabels.size === 0) {
                yield* household.role === SyncZoneRoleEnum.OWNER
                    ? completeOwnerReconciliation(household.zoneName)
                    : triggerSyncNow(ICloudSyncScope.SHARED);
            }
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

        const keepDownloaded = Effect.fnUntraced(function* (download: CloudSyncDownloadInterface, event: ICloudFetchedChangesEvent) {
            const isWanted = ({ zoneName, recordType }: Pick<ICloudFetchedDeletion, 'zoneName' | 'recordType'>) =>
                zoneName === download.zoneName && recordType === CLOUD_SYNC_RECORDS.docRecordType;

            for (const doc of yield* ownService.decodeDocs(event.records.filter(isWanted))) {
                download.records.set(doc.syncId, doc);
            }

            event.deletions.filter(isWanted).forEach(({ recordName }) => download.records.delete(recordName));
            yield* Ref.update(state.session, current => ({
                ...current,
                fetchedRecordCount: current.fetchedRecordCount + event.records.length
            }));
            yield* state.publish;
        });

        const completeSharedReconciliation = Effect.fnUntraced(function* () {
            const household = state.zones.get(HOUSEHOLD_SYNC_ZONE);

            if (
                household?.databaseScope === SyncDatabaseScopeEnum.SHARED &&
                !(yield* Ref.get(state.session)).isReconciling &&
                state.pausedLabels.size === 0 &&
                (yield* reconcileZone(HOUSEHOLD_SYNC_ZONE, ICloudSyncScope.SHARED, household.zoneName))
            ) {
                yield* state.finishReconciliation({ isHouseholdReconciling: false });
            }
        });

        return {
            handleStateSerialization: Effect.fn('CloudSyncFetchService.handleStateSerialization')(function* (
                event: ICloudStateSerializationEvent
            ) {
                const isBatchFailed = yield* Ref.get(state.isBatchFailed);
                const download = yield* Ref.get(state.download);

                if (isBatchFailed || state.ownerTransferRetries.size > 0 || isDefined(download)) {
                    return;
                }

                if (event.scope === ICloudSyncScope.SHARED) {
                    if ((yield* Ref.get(state.session)).isSharedEngineRunning) {
                        yield* stateStore.update({ sharedStateSerialization: event.stateSerialization });
                    }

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
                const download = yield* Ref.get(state.download);

                if (isDefined(download)) {
                    yield* keepDownloaded(download, event);

                    return;
                }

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

                const result = state.isSwitched()
                    ? yield* ownService.receive(event.records, event.deletions)
                    : yield* applyService.apply({ records, deletions }, true);

                yield* state.trackPausedZones(result.pausedZones);

                yield* Ref.update(state.session, current => ({
                    ...current,
                    fetchedRecordCount: current.fetchedRecordCount + event.records.length
                }));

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

                if (!isBatchFailed) {
                    state.fetchedScopes.add(event.scope);
                }

                if (event.scope === ICloudSyncScope.SHARED) {
                    if (!isBatchFailed && !state.isSwitched()) {
                        yield* applyAwaited(event.scope);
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

                const download = yield* Ref.get(state.download);

                if (!state.isSwitched() && !isDefined(download)) {
                    yield* applyAwaited(event.scope).pipe(Effect.onError(() => patch({ isFetching: false })));
                    yield* flushOwnerTransferRetries().pipe(Effect.onError(() => patch({ isFetching: false })));
                }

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
                yield* householdService.removeFormerMembersUnlocked();
                yield* switchService.advanceUnlocked();
            }, locked)
        };
    })
}) {
    static readonly layer = Layer.effect(CloudSyncFetchService, CloudSyncFetchService.make).pipe(
        Layer.provide([
            cloudSyncDomainLayer,
            CloudSyncSessionState.layer,
            CloudSyncOwnService.layer,
            CloudSyncDrainService.layer,
            CloudSyncHouseholdService.layer,
            CloudSyncSwitchService.layer
        ])
    );
}
