import {
    Db,
    HOUSEHOLD_SYNC_ZONE,
    PERSONAL_SYNC_ZONE,
    SyncDatabaseScopeEnum,
    SyncRecordRepository,
    SyncRecordTypeEnum,
    SyncZoneRoleEnum
} from '@budgie/contracts';
import * as Clock from 'effect/Clock';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Ref from 'effect/Ref';

import { isDefined, isNotEmptyArray, isNumber } from '@rnw-community/shared';

import { SyncPendingRepository } from '../../apply/repository/sync-pending.repository';
import { SyncApplyService } from '../../apply/service/sync-apply.service';
import { readMovedField } from '../../apply/utils/read-moved-field.util';
import { SyncAutomationService } from '../../automation/service/sync-automation.service';
import { HouseholdEndModeEnum } from '../../household/enum/household-end-mode.enum';
import { SYNC_MOVED_FROM_FIELD, SYNC_MOVED_TO_FIELD } from '../../mapping/constant/sync-moved-fields.constant';
import { SYNC_RECORD_SCHEMA_VERSION } from '../../mapping/constant/sync-record-schema-version.constant';
import { SyncRestoreReconciliationService } from '../../reconciliation/service/sync-restore-reconciliation.service';
import { ICloudSyncScope } from '../../transport/enum/icloud-sync-scope.enum';
import { CLOUD_SYNC_RECORDS } from '../constant/cloud-sync-records.constant';
import { cloudSyncDomainLayer } from '../layer/cloud-sync-domain.layer';
import { CloudSyncHost } from '../port/cloud-sync-host.port';
import { CloudSyncStateStore } from '../port/cloud-sync-state-store.port';
import { CloudSyncTransport } from '../port/cloud-sync-transport.port';
import { automateSyncApplyResult } from '../utils/automate-sync-apply-result.util';
import { isCloudSyncSideRecordType } from '../utils/is-cloud-sync-side-record-type.util';
import { isZoneGone } from '../utils/is-zone-gone.util';
import { mergeSyncApplyResults } from '../utils/merge-sync-apply-results.util';
import { toCloudSyncEnvelope } from '../utils/to-cloud-sync-envelope.util';

import { BankOwnershipService } from './bank-ownership.service';
import { CloudSyncDrainService } from './cloud-sync-drain.service';
import { CloudSyncEngineService } from './cloud-sync-engine.service';
import { CloudSyncHouseholdService } from './cloud-sync-household.service';
import { CloudSyncOwnService } from './cloud-sync-own.service';
import { CloudSyncSessionState } from './cloud-sync-session-state.service';
import { CloudSyncSwitchService } from './cloud-sync-switch.service';

import type { SyncApplyResultInterface } from '../../apply/interface/sync-apply-result.interface';
import type { SyncIncomingDeletionInterface } from '../../apply/interface/sync-incoming-deletion.interface';
import type { SyncIncomingRecordInterface } from '../../apply/interface/sync-incoming-record.interface';
import type { ICloudFetchedChangesEvent } from '../../transport/interface/icloud-fetched-changes-event.interface';
import type { ICloudScopedEvent } from '../../transport/interface/icloud-scoped-event.interface';
import type { ICloudStateSerializationEvent } from '../../transport/interface/icloud-state-serialization-event.interface';
import type { CloudSyncEnvelopeInterface } from '../interface/cloud-sync-envelope.interface';
import type { SyncRecordCreateEntityInterface } from '@budgie/contracts';

export class CloudSyncFetchService extends Context.Service<CloudSyncFetchService>()('@budgie/cloud-sync/CloudSyncFetchService', {
    make: Effect.gen(function* () {
        const transport = yield* CloudSyncTransport;
        const stateStore = yield* CloudSyncStateStore;
        const host = yield* CloudSyncHost;
        const applyService = yield* SyncApplyService;
        const pendingRepository = yield* SyncPendingRepository;
        const recordRepository = yield* SyncRecordRepository;
        const reconciliationService = yield* SyncRestoreReconciliationService;
        const bankOwnershipService = yield* BankOwnershipService;
        const automationService = yield* SyncAutomationService;
        const state = yield* CloudSyncSessionState;
        const ownService = yield* CloudSyncOwnService;
        const switchService = yield* CloudSyncSwitchService;
        const drainService = yield* CloudSyncDrainService;
        const engineService = yield* CloudSyncEngineService;
        const householdService = yield* CloudSyncHouseholdService;
        const accountRecordType: string = SyncRecordTypeEnum.ACCOUNT;
        const scope = ICloudSyncScope.PRIVATE;
        const { lockedBatch, lockedEvent, patch, patchPrivateFetch, privateFetch } = state;
        const { drainUnlocked, storeSideRecord, triggerSyncNow } = drainService;

        const automate = (result: SyncApplyResultInterface) => automateSyncApplyResult(state, automationService, result);

        const flushPendingAutomation = Effect.fnUntraced(function* () {
            const { automation } = yield* Ref.get(privateFetch);

            if (isDefined(automation)) {
                yield* patchPrivateFetch({ automation: null });
                yield* automate(automation).pipe(
                    Effect.onError(() => patchPrivateFetch({ stateSerialization: null })),
                    Effect.ensuring(patchPrivateFetch({ isRunning: false }))
                );
            } else {
                yield* patchPrivateFetch({ isRunning: false });
            }
        });

        const readShared = Effect.fnUntraced(function* (zoneName: string, ownerName: string, syncId: string) {
            const record = yield* transport.fetchRecord(ICloudSyncScope.SHARED, zoneName, syncId);
            const zone = record ?? (yield* transport.findJoinedHousehold(zoneName));

            if (zone?.ownerName !== ownerName || zone.zoneName !== zoneName) {
                return null;
            }

            return isDefined(record) ? [record] : [];
        });

        const readDestination = Effect.fnUntraced(function* (label: string, syncId: string) {
            if (label !== PERSONAL_SYNC_ZONE && label !== HOUSEHOLD_SYNC_ZONE) {
                return null;
            }

            const zone = state.zones.get(label);

            if (zone?.databaseScope === SyncDatabaseScopeEnum.SHARED) {
                return yield* readShared(zone.zoneName, zone.ownerName, syncId);
            }

            if (!isDefined(zone) && label !== HOUSEHOLD_SYNC_ZONE) {
                return null;
            }

            const zoneName = zone?.zoneName ?? state.householdZoneName();
            const record = yield* transport.fetchRecord(scope, zoneName, syncId);
            const records = isDefined(record) ? [record] : [];

            if (isDefined(zone) || (isDefined(record) && !isNumber(record.encryptedFields['deletedAt']))) {
                return records;
            }

            const joined = yield* transport.findJoinedHousehold(zoneName);

            if (!isDefined(joined)) {
                return records;
            }

            const shared = yield* readShared(zoneName, joined.ownerName, syncId);

            return isDefined(shared) ? [...records, ...shared] : null;
        });

        const readDestinations = Effect.fnUntraced(
            function* (labels: readonly string[], syncId: string, isPersonalOnly: boolean) {
                const pending = new Set(labels);
                const moveSources = new Set<string>();
                const live: CloudSyncEnvelopeInterface[] = [];

                for (const zone of pending) {
                    if (moveSources.has(zone)) {
                        return null;
                    }

                    pending.delete(zone);
                    const records = yield* readDestination(zone, syncId);

                    if (!isDefined(records)) {
                        return null;
                    }

                    for (const record of records) {
                        if (record.schemaVersion > SYNC_RECORD_SCHEMA_VERSION || record.recordName !== syncId) {
                            return null;
                        }

                        if (isNumber(record.encryptedFields['deletedAt'])) {
                            const movedTo = readMovedField(record, SYNC_MOVED_TO_FIELD);

                            if (!isPersonalOnly && isDefined(movedTo) && !live.some(destination => destination.zone === movedTo)) {
                                moveSources.add(zone);
                                pending.add(movedTo);
                            }
                        } else if (!isPersonalOnly || !isDefined(readMovedField(record, SYNC_MOVED_FROM_FIELD))) {
                            if (!state.zones.has(zone)) {
                                return null;
                            }

                            live.push(toCloudSyncEnvelope(record, zone));
                        }
                    }
                }

                return live;
            },
            Effect.orElseSucceed(() => null)
        );

        const applyAwaited = (fetchedScope: ICloudSyncScope) =>
            applyService.applyAwaited(
                [PERSONAL_SYNC_ZONE, HOUSEHOLD_SYNC_ZONE].filter(zone => state.scopeOf(zone) === fetchedScope),
                automate,
                readDestinations
            );

        const inventory = (inventoryScope: ICloudSyncScope, zoneName: string) =>
            transport
                .fetchZoneInventory(inventoryScope, zoneName)
                .pipe(Effect.map(records => new Set(records.map(({ recordName }) => recordName))));

        const reconcileHousehold = Effect.fnUntraced(function* (names: ReadonlySet<string>) {
            for (const result of yield* reconciliationService.complete(HOUSEHOLD_SYNC_ZONE, names)) {
                yield* automate(result);
            }

            yield* state.finishReconciliation({ isHouseholdReconciling: false });
        });

        const endOwnerHousehold = Effect.fnUntraced(function* (zoneName: string) {
            yield* transport.deleteZone(scope, zoneName).pipe(Effect.catchTag('CloudSyncTransportError', () => Effect.void));
            yield* householdService.endHouseholdUnlocked(HouseholdEndModeEnum.KEEP_PERSONAL_COPY);
        });

        const reconcileInventories = Effect.fnUntraced(function* (isActive: boolean) {
            const { isReconciling, isHouseholdReconciling } = yield* Ref.get(state.session);
            const household = state.zones.get(HOUSEHOLD_SYNC_ZONE);
            const readHousehold = yield* Effect.cached(
                isDefined(household) ? inventory(state.scopeOf(HOUSEHOLD_SYNC_ZONE), household.zoneName) : Effect.succeed(new Set<string>())
            );

            if (isReconciling) {
                const personal = yield* inventory(scope, CLOUD_SYNC_RECORDS.personalZoneName);
                const destinations = readHousehold.pipe(Effect.catchIf(isZoneGone, () => Effect.succeed(new Set<string>())));
                const results = yield* reconciliationService.complete(PERSONAL_SYNC_ZONE, personal, destinations);

                for (const result of results) {
                    yield* automate(result);
                }

                yield* state.finishReconciliation({ isReconciling: false });
            }

            if (!isHouseholdReconciling || !isDefined(household) || state.pausedLabels.size > 0) {
                return;
            }

            if (household.role === SyncZoneRoleEnum.PARTICIPANT) {
                const names = yield* readHousehold.pipe(Effect.catchIf(isZoneGone, () => Effect.succeed(null)));

                return yield* isDefined(names)
                    ? reconcileHousehold(names)
                    : householdService.endHouseholdUnlocked(HouseholdEndModeEnum.DROP);
            }

            yield* isActive ? Effect.flatMap(readHousehold, reconcileHousehold) : endOwnerHousehold(household.zoneName);
        });

        const completeReconciliation = Effect.fnUntraced(
            function* (fetchedScope: ICloudSyncScope) {
                const { isReconciling, isHouseholdReconciling, isInitialFetchComplete, isFetching } = yield* Ref.get(state.session);
                if (!isReconciling && !isHouseholdReconciling) {
                    return;
                }

                if (
                    fetchedScope === ICloudSyncScope.SHARED &&
                    (!isInitialFetchComplete ||
                        isFetching ||
                        state.failedBatches.has(scope) ||
                        state.scopeOf(HOUSEHOLD_SYNC_ZONE) !== ICloudSyncScope.SHARED)
                ) {
                    return;
                }

                const meta = yield* recordRepository.find(PERSONAL_SYNC_ZONE, CLOUD_SYNC_RECORDS.metaRecordName);

                if (!isDefined(meta?.systemFields) || state.pausedLabels.has(PERSONAL_SYNC_ZONE)) {
                    return;
                }

                if (!state.zones.has(HOUSEHOLD_SYNC_ZONE)) {
                    yield* householdService.discoverForRestore;
                }

                const household = state.zones.get(HOUSEHOLD_SYNC_ZONE);

                if (!isDefined(household)) {
                    return yield* reconcileInventories(false);
                }

                const isParticipant = household.role === SyncZoneRoleEnum.PARTICIPANT;

                if (!isParticipant && !isHouseholdReconciling) {
                    return yield* engineService.restartUnlocked;
                }

                if (isParticipant && fetchedScope === scope && state.pausedLabels.size === 0) {
                    return yield* triggerSyncNow(ICloudSyncScope.SHARED);
                }

                const isActive = yield* householdService.isHouseholdShareActive(household);

                if (!isActive && isParticipant) {
                    yield* householdService.endHouseholdUnlocked(HouseholdEndModeEnum.DROP);

                    return yield* householdService.discoverForRestore;
                }

                if (!isActive && state.pausedLabels.size === 0) {
                    const joined = yield* transport.findJoinedHousehold(state.householdZoneName());

                    if (isDefined(joined)) {
                        yield* endOwnerHousehold(household.zoneName);

                        return yield* householdService.joinHousehold(joined);
                    }
                }

                yield* reconcileInventories(isActive);
            },
            Effect.catchTag('CloudSyncTransportError', () => Effect.void)
        );

        const flushOwnerTransferRetries = Effect.fnUntraced(function* () {
            if (state.ownerTransferRetries.size === 0) {
                return;
            }

            yield* applyService.enqueueOwnerTransfers(
                [...state.ownerTransferRetries].flatMap(([linkId, targets]) => [...targets].map(zone => ({ linkId, zone })))
            );
            state.ownerTransferRetries.clear();
        });

        const countFetched = (event: ICloudFetchedChangesEvent) =>
            Ref.update(state.session, current => ({
                ...current,
                fetchedRecordCount: current.fetchedRecordCount + event.records.length
            }));

        return {
            handleStateSerialization: Effect.fn('CloudSyncFetchService.handleStateSerialization')(function* (
                event: ICloudStateSerializationEvent
            ) {
                const download = yield* Ref.get(state.download);

                if (state.failedBatches.has(event.scope) || state.ownerTransferRetries.size > 0 || isDefined(download)) {
                    return;
                }

                if (event.scope === ICloudSyncScope.SHARED) {
                    yield* stateStore.update({ sharedStateSerialization: event.stateSerialization });

                    return;
                }

                const { isRunning, automation } = yield* Ref.get(privateFetch);

                if (isRunning || isDefined(automation)) {
                    yield* patchPrivateFetch({ stateSerialization: event.stateSerialization });

                    return;
                }

                yield* stateStore.update({ stateSerialization: event.stateSerialization });
            }, lockedEvent),
            handleWillFetch: Effect.fn('CloudSyncFetchService.handleWillFetch')(function* (event: ICloudScopedEvent) {
                if (event.scope === ICloudSyncScope.SHARED) {
                    return;
                }

                if (state.isFetched(scope)) {
                    state.invalidateRead(scope);
                }

                yield* patchPrivateFetch({ isRunning: true, stateSerialization: null });
                yield* patch({ isFetching: true });
            }, lockedEvent),
            handleFetchedChanges: Effect.fn('CloudSyncFetchService.handleFetchedChanges')(function* (event: ICloudFetchedChangesEvent) {
                const download = yield* Ref.get(state.download);

                if (isDefined(download)) {
                    yield* switchService.keepDownloaded(download, event.records);
                    yield* countFetched(event);
                    yield* state.publish;

                    return;
                }

                const records: SyncIncomingRecordInterface[] = [];
                const deletions: SyncIncomingDeletionInterface[] = [];

                for (const record of event.records) {
                    const label = state.labelOf(record);

                    if (isDefined(label) && isCloudSyncSideRecordType(record.recordType)) {
                        yield* storeSideRecord(toCloudSyncEnvelope(record, label), record.systemFields);
                    } else if (isDefined(label) && !state.isSwitched()) {
                        records.push({ record: toCloudSyncEnvelope(record, label), systemFields: record.systemFields });
                    }
                }

                const { isReconciling, isHouseholdReconciling } = yield* Ref.get(state.session);
                const deferred: Pick<SyncRecordCreateEntityInterface, 'syncZone' | 'syncId'>[] = [];

                for (const deletion of event.deletions) {
                    const label = state.labelOf(deletion);

                    if (isDefined(label) && !isCloudSyncSideRecordType(deletion.recordType)) {
                        const isRestoringZone = label === PERSONAL_SYNC_ZONE ? isReconciling : isHouseholdReconciling;

                        if (isRestoringZone && deletion.recordType === accountRecordType && !state.pausedLabels.has(label)) {
                            deferred.push({ syncZone: label, syncId: deletion.recordName });
                        } else {
                            deletions.push({ recordType: deletion.recordType, recordName: deletion.recordName, zone: label });
                        }
                    }
                }

                const result = state.isSwitched()
                    ? yield* ownService.receive(event.records, event.deletions)
                    : yield* applyService.apply({ records, deletions }, true);

                if (isNotEmptyArray(deferred)) {
                    yield* Db.transaction(
                        Effect.andThen(pendingRepository.removePendingBatch(deferred), recordRepository.deferAccountDeletions(deferred))
                    );
                }

                yield* state.trackPausedZones(result.pausedZones);

                yield* countFetched(event);

                const { isRunning, automation } = yield* Ref.get(privateFetch);

                if (event.scope === ICloudSyncScope.PRIVATE && isRunning) {
                    yield* state.trackOwnerTransferRetries(result.ownerTransferRetries);
                    yield* patchPrivateFetch({ automation: isDefined(automation) ? mergeSyncApplyResults(automation, result) : result });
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
                const isBatchFailed = state.failedBatches.has(event.scope);

                if (event.scope === ICloudSyncScope.SHARED) {
                    if (!isBatchFailed && !state.isSwitched()) {
                        yield* applyAwaited(event.scope);
                        yield* flushOwnerTransferRetries();

                        yield* completeReconciliation(event.scope);
                    }

                    yield* drainUnlocked();

                    return;
                }

                yield* flushPendingAutomation();

                const { stateSerialization } = yield* Ref.get(privateFetch);

                yield* patchPrivateFetch({ stateSerialization: null });

                if (isBatchFailed) {
                    yield* patch({ isFetching: false });

                    return;
                }

                const download = yield* Ref.get(state.download);

                if (!state.isSwitched() && !isDefined(download)) {
                    yield* applyAwaited(event.scope).pipe(Effect.onError(() => patch({ isFetching: false })));
                    yield* flushOwnerTransferRetries().pipe(Effect.onError(() => patch({ isFetching: false })));
                }

                if (isDefined(stateSerialization)) {
                    yield* stateStore.update({ stateSerialization });
                }

                yield* patch({
                    isFetching: false,
                    isInitialFetchComplete: true,
                    lastSyncedAt: yield* Clock.currentTimeMillis
                });

                yield* completeReconciliation(event.scope);

                for (const quotaKey of state.quotaKeys) {
                    state.failedKeys.delete(quotaKey);
                }

                state.quotaKeys.clear();
                yield* bankOwnershipService.evaluate();
                yield* drainUnlocked();
                yield* householdService.removeFormerMembersUnlocked();
                yield* switchService.advanceUnlocked();
            }, lockedEvent),
            handleFinishedSync: Effect.fn('CloudSyncFetchService.handleFinishedSync')(function* (start: ICloudScopedEvent) {
                state.finishRead(start);

                if (state.isFetched(start.scope)) {
                    yield* drainUnlocked();
                    yield* switchService.advanceUnlocked();
                }
            }, lockedEvent)
        };
    })
}) {
    static readonly layer = Layer.effect(CloudSyncFetchService, CloudSyncFetchService.make).pipe(
        Layer.provide([
            cloudSyncDomainLayer,
            SyncPendingRepository.layer,
            CloudSyncEngineService.layer,
            CloudSyncSessionState.layer,
            CloudSyncOwnService.layer,
            CloudSyncDrainService.layer,
            CloudSyncHouseholdService.layer,
            CloudSyncSwitchService.layer
        ])
    );
}
