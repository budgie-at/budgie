import { HOUSEHOLD_SYNC_ZONE, SyncDatabaseScopeEnum, SyncZoneRegistryRepository, SyncZoneRoleEnum } from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Ref from 'effect/Ref';

import { isDefined, isEmptyArray, isNotEmptyArray, isNotEmptyString } from '@rnw-community/shared';

import { HouseholdEndModeEnum } from '../../household/enum/household-end-mode.enum';
import { HouseholdJoinStatusEnum } from '../../household/enum/household-join-status.enum';
import { HouseholdMembershipService } from '../../household/service/household-membership.service';
import { ICloudAccountStatusEnum } from '../../transport/enum/icloud-account-status.enum';
import { ICloudErrorCode } from '../../transport/enum/icloud-error-code.enum';
import { ICloudParticipantAcceptanceStatus } from '../../transport/enum/icloud-participant-acceptance-status.enum';
import { ICloudShareChange } from '../../transport/enum/icloud-share-change.enum';
import { ICloudShareOutcome } from '../../transport/enum/icloud-share-outcome.enum';
import { ICloudSyncScope } from '../../transport/enum/icloud-sync-scope.enum';
import { cloudSyncDomainLayer } from '../layer/cloud-sync-domain.layer';
import { CloudSyncHost } from '../port/cloud-sync-host.port';
import { CloudSyncStateStore } from '../port/cloud-sync-state-store.port';
import { CloudSyncTransport } from '../port/cloud-sync-transport.port';

import { CloudSyncDrainService } from './cloud-sync-drain.service';
import { CloudSyncOwnService } from './cloud-sync-own.service';
import { CloudSyncSessionState } from './cloud-sync-session-state.service';

import type { ICloudShareAcceptedEvent } from '../../transport/interface/icloud-share-accepted-event.interface';
import type { ICloudShareChangedEvent } from '../../transport/interface/icloud-share-changed-event.interface';

export class CloudSyncHouseholdService extends Context.Service<CloudSyncHouseholdService>()(
    '@budgie/cloud-sync/CloudSyncHouseholdService',
    {
        make: Effect.gen(function* () {
            const transport = yield* CloudSyncTransport;
            const stateStore = yield* CloudSyncStateStore;
            const host = yield* CloudSyncHost;
            const zoneRegistryRepository = yield* SyncZoneRegistryRepository;
            const householdMembershipService = yield* HouseholdMembershipService;
            const state = yield* CloudSyncSessionState;
            const drainService = yield* CloudSyncDrainService;
            const ownService = yield* CloudSyncOwnService;
            const scope = ICloudSyncScope.PRIVATE;
            const isUserRecordName = (participantId: string) => participantId.startsWith('_');
            const { locked, patch, refreshZones } = state;
            const { drainUnlocked, triggerSyncNow } = drainService;

            const endHouseholdUnlocked = Effect.fnUntraced(function* (mode: HouseholdEndModeEnum) {
                if ((yield* Ref.get(state.session)).isSharedEngineRunning) {
                    yield* transport
                        .stopSync(ICloudSyncScope.SHARED)
                        .pipe(Effect.catchTags({ CloudSyncTransportError: () => Effect.void }));
                }

                for (const [itemKey, item] of state.pushed) {
                    if (
                        item.syncZone === HOUSEHOLD_SYNC_ZONE ||
                        [...item.records, ...item.deleteTargets].some(target => target.zone === HOUSEHOLD_SYNC_ZONE)
                    ) {
                        state.dropItem(itemKey);
                    }
                }

                for (const keys of [state.heldKeys, state.failedKeys, state.quotaKeys]) {
                    for (const key of keys) {
                        if (key.startsWith(`${HOUSEHOLD_SYNC_ZONE}|`)) {
                            keys.delete(key);
                        }
                    }
                }

                state.sentCopies.clear();

                if (state.isSwitched()) {
                    yield* ownService.forgetFamily;
                    yield* zoneRegistryRepository.remove(HOUSEHOLD_SYNC_ZONE);
                } else {
                    yield* mode === HouseholdEndModeEnum.KEEP_PERSONAL_COPY
                        ? householdMembershipService.keepPersonalCopy()
                        : householdMembershipService.dropHouseholdData();
                }

                yield* stateStore.update({ sharedStateSerialization: null, householdOwnerDisplayName: null });
                yield* patch({ isSharedEngineRunning: false });

                if ((yield* Ref.get(state.session)).isHouseholdReconciling) {
                    yield* state.finishReconciliation({ isHouseholdReconciling: false });
                }

                yield* refreshZones();
                state.pausedLabels.delete(HOUSEHOLD_SYNC_ZONE);
                yield* host.publishJoin(HouseholdJoinStatusEnum.NONE, null);
                yield* host.bumpHouseholdRefresh;

                if (mode === HouseholdEndModeEnum.KEEP_PERSONAL_COPY) {
                    yield* drainUnlocked();
                }
            });

            const isHouseholdShareActive = (zoneName: string) =>
                transport.getShareParticipants(zoneName).pipe(
                    Effect.map(isNotEmptyArray),
                    Effect.catchTags({
                        CloudSyncTransportError: error =>
                            Effect.succeed(
                                error.code !== ICloudErrorCode.ZONE_NOT_FOUND && error.code !== ICloudErrorCode.USER_DELETED_ZONE
                            )
                    })
                );

            const refreshPrivateOwnerName = Effect.fnUntraced(
                function* () {
                    const household = state.zones.get(HOUSEHOLD_SYNC_ZONE);
                    const participants = isDefined(household) ? yield* transport.getShareParticipants(household.zoneName) : [];
                    yield* Ref.set(
                        state.privateOwnerName,
                        participants.find(participant => participant.isCurrentUser)?.displayName ?? null
                    );
                },
                Effect.catchTag('CloudSyncTransportError', () => Effect.void)
            );

            const startSharedEngineUnlocked = Effect.fnUntraced(function* (isRestoring: boolean) {
                const household = state.zones.get(HOUSEHOLD_SYNC_ZONE);

                if (!isDefined(household) || household.databaseScope !== SyncDatabaseScopeEnum.SHARED) {
                    return;
                }

                if (isRestoring && !(yield* isHouseholdShareActive(household.zoneName))) {
                    yield* endHouseholdUnlocked(HouseholdEndModeEnum.DROP);

                    return;
                }

                yield* refreshPrivateOwnerName();
                const sharedStateSerialization = isRestoring ? null : (yield* stateStore.read).sharedStateSerialization;

                yield* stateStore.update({ sharedStateSerialization });
                yield* transport
                    .startSync(ICloudSyncScope.SHARED, sharedStateSerialization)
                    .pipe(
                        Effect.catchTag('CloudSyncTransportError', error =>
                            error.code === ICloudErrorCode.INVALID_STATE
                                ? stateStore
                                      .update({ sharedStateSerialization: null })
                                      .pipe(Effect.andThen(transport.startSync(ICloudSyncScope.SHARED, null)))
                                : Effect.fail(error)
                        )
                    );
                yield* patch({ isSharedEngineRunning: true });
                yield* drainUnlocked();
                yield* triggerSyncNow(ICloudSyncScope.SHARED);
            });

            const upsertOwnerHouseholdZone = () => state.registerPrivateZone(HOUSEHOLD_SYNC_ZONE, state.householdZoneName());

            const registerJoinedHouseholdUnlocked = Effect.fnUntraced(function* (
                zone: Pick<ICloudShareAcceptedEvent, 'zoneName' | 'ownerName' | 'ownerDisplayName'>
            ) {
                const existing = yield* zoneRegistryRepository.findByLabel(HOUSEHOLD_SYNC_ZONE);

                const isTaken = isDefined(existing) && (existing.role === SyncZoneRoleEnum.OWNER || existing.ownerName !== zone.ownerName);

                if (isTaken || zone.zoneName !== state.householdZoneName()) {
                    return;
                }

                yield* zoneRegistryRepository.upsert({
                    zoneLabel: HOUSEHOLD_SYNC_ZONE,
                    zoneName: zone.zoneName,
                    ownerName: zone.ownerName,
                    databaseScope: SyncDatabaseScopeEnum.SHARED,
                    role: SyncZoneRoleEnum.PARTICIPANT
                });
                yield* stateStore.update({
                    householdOwnerDisplayName: isNotEmptyString(zone.ownerDisplayName) ? zone.ownerDisplayName : null
                });
                yield* refreshZones();

                if ((yield* Ref.get(state.session)).isEngineRunning) {
                    yield* startSharedEngineUnlocked(false);
                }

                yield* host.bumpHouseholdRefresh;
            });

            const publishJoinedUnlocked = (zone: Pick<ICloudShareAcceptedEvent, 'ownerName' | 'ownerDisplayName'>) =>
                Effect.suspend(() => {
                    const household = state.zones.get(HOUSEHOLD_SYNC_ZONE);
                    const isJoined = household?.role === SyncZoneRoleEnum.PARTICIPANT && household.ownerName === zone.ownerName;

                    return host.publishJoin(
                        isJoined ? HouseholdJoinStatusEnum.JOINED : HouseholdJoinStatusEnum.NONE,
                        isJoined ? (zone.ownerDisplayName ?? null) : null
                    );
                });

            const discoverHouseholdUnlocked = Effect.fnUntraced(
                function* () {
                    const existingHousehold = yield* zoneRegistryRepository.findByLabel(HOUSEHOLD_SYNC_ZONE);

                    if (isDefined(existingHousehold)) {
                        return;
                    }

                    if ((yield* stateStore.read).isHouseholdCleanupPending) {
                        return;
                    }

                    const owned = yield* transport.findOwnedHousehold(state.householdZoneName());

                    if (isDefined(owned)) {
                        yield* upsertOwnerHouseholdZone();
                        yield* refreshZones();

                        if ((yield* Ref.get(state.session)).isEngineRunning) {
                            yield* startSharedEngineUnlocked(false);
                        }

                        yield* host.bumpHouseholdRefresh;

                        return;
                    }

                    const joined = yield* transport.findJoinedHousehold(state.householdZoneName());

                    if (isDefined(joined)) {
                        yield* registerJoinedHouseholdUnlocked(joined);
                        yield* publishJoinedUnlocked(joined);
                    }
                },
                Effect.catchTags({ CloudSyncTransportError: () => Effect.void })
            );

            const deleteHouseholdZone = Effect.suspend(() =>
                transport
                    .stopSharing(state.householdZoneName())
                    .pipe(
                        Effect.catchTags({ CloudSyncTransportError: () => Effect.void }),
                        Effect.andThen(Effect.suspend(() => transport.deleteZone(scope, state.householdZoneName()))),
                        Effect.as(true),
                        Effect.catchTags({
                            CloudSyncTransportError: error => Effect.succeed(error.code === ICloudErrorCode.ZONE_NOT_FOUND)
                        })
                    )
            );

            const finishHouseholdCleanupUnlocked = Effect.fnUntraced(
                function* () {
                    if (!(yield* stateStore.read).isHouseholdCleanupPending) {
                        return;
                    }

                    if ((yield* transport.getAccountStatus).status !== ICloudAccountStatusEnum.AVAILABLE) {
                        return;
                    }

                    if (yield* deleteHouseholdZone) {
                        yield* stateStore.update({ isHouseholdCleanupPending: false });
                    }
                },
                Effect.catchTags({ CloudSyncTransportError: () => Effect.void })
            );

            const prepareHouseholdOwnerZone = Effect.fn('CloudSyncHouseholdService.prepareHouseholdOwnerZone')(function* () {
                const existing = yield* zoneRegistryRepository.findByLabel(HOUSEHOLD_SYNC_ZONE);

                if (existing?.role === SyncZoneRoleEnum.PARTICIPANT) {
                    return;
                }

                yield* finishHouseholdCleanupUnlocked();
                yield* transport.ensureZone(scope, state.householdZoneName());
                yield* upsertOwnerHouseholdZone();
                yield* refreshZones();

                if (state.isSwitched()) {
                    yield* drainUnlocked();
                }
            }, locked);

            const deleteCopies = Effect.fnUntraced(function* (isRemoved: (person: string) => boolean) {
                const recordIds = yield* ownService.listCopyIds(isRemoved);

                if (isNotEmptyArray(recordIds)) {
                    yield* transport.addPendingDeletes(state.scopeOf(HOUSEHOLD_SYNC_ZONE), recordIds);
                }
            });

            const removeFormerMembersUnlocked = Effect.fnUntraced(
                function* () {
                    const person = yield* ownService.findPerson;
                    const isOther = (name: string) => name !== person;
                    const otherIds = yield* ownService.listCopyIds(isOther);

                    if (state.zones.get(HOUSEHOLD_SYNC_ZONE)?.role !== SyncZoneRoleEnum.OWNER || isEmptyArray(otherIds)) {
                        return;
                    }

                    const accepted = (yield* transport.getShareParticipants(state.householdZoneName()))
                        .filter(({ acceptanceStatus }) => acceptanceStatus === ICloudParticipantAcceptanceStatus.ACCEPTED)
                        .map(({ participantId }) => participantId);

                    if (isNotEmptyArray(accepted) && accepted.every(isUserRecordName)) {
                        yield* deleteCopies(name => isOther(name) && !accepted.includes(name));
                    }
                },
                Effect.catchTags({ CloudSyncTransportError: () => Effect.void })
            );

            return {
                endHouseholdUnlocked,
                prepareHouseholdOwnerZone,
                isHouseholdShareActive,
                refreshPrivateOwnerName,
                startSharedEngineUnlocked,
                discoverHouseholdUnlocked,
                finishHouseholdCleanupUnlocked,
                discoverHousehold: locked(discoverHouseholdUnlocked()),
                removeFormerMembersUnlocked,
                participants: Effect.suspend(() => transport.getShareParticipants(state.householdZoneName())),
                removeParticipant: Effect.fn('CloudSyncHouseholdService.removeParticipant')(function* (participantId: string) {
                    if (state.isSwitched() && isUserRecordName(participantId)) {
                        yield* transport.addPendingDeletes(scope, [ownService.memberIdOf(participantId)]);
                        yield* transport.syncNow(scope);
                    }

                    yield* transport.removeParticipant(state.householdZoneName(), participantId);
                }, locked),
                handleShareAccepted: Effect.fn('CloudSyncHouseholdService.handleShareAccepted')(function* (
                    event: ICloudShareAcceptedEvent
                ) {
                    if (event.outcome === ICloudShareOutcome.JOINING) {
                        yield* host.publishJoin(HouseholdJoinStatusEnum.JOINING, event.ownerDisplayName ?? null);

                        return;
                    }

                    if (event.outcome !== ICloudShareOutcome.ACCEPTED) {
                        yield* host.publishJoin(HouseholdJoinStatusEnum.FAILED, event.ownerDisplayName ?? null);
                        yield* host.notifyJoinFailed;
                        yield* locked(host.bumpHouseholdRefresh);

                        return;
                    }

                    yield* locked(registerJoinedHouseholdUnlocked(event).pipe(Effect.andThen(publishJoinedUnlocked(event))));
                }),
                handleShareChanged: Effect.fn('CloudSyncHouseholdService.handleShareChanged')(function* (event: ICloudShareChangedEvent) {
                    if (
                        event.change === ICloudShareChange.STOPPED &&
                        state.zones.get(HOUSEHOLD_SYNC_ZONE)?.role === SyncZoneRoleEnum.OWNER
                    ) {
                        yield* transport.deleteZone(scope, state.householdZoneName());
                        yield* endHouseholdUnlocked(HouseholdEndModeEnum.KEEP_PERSONAL_COPY);
                    } else {
                        yield* host.bumpHouseholdRefresh;
                    }
                }, locked),
                invite: Effect.fn('CloudSyncHouseholdService.invite')(function* () {
                    yield* prepareHouseholdOwnerZone();
                    yield* transport.createHouseholdShare(state.householdZoneName());
                    yield* refreshPrivateOwnerName();
                }),
                stopHouseholdSharing: Effect.fn('CloudSyncHouseholdService.stopHouseholdSharing')(function* () {
                    yield* transport.stopSharing(state.householdZoneName());
                    yield* transport.deleteZone(scope, state.householdZoneName());
                    yield* endHouseholdUnlocked(HouseholdEndModeEnum.KEEP_PERSONAL_COPY);
                }, locked),
                removeEmptyHousehold: Effect.fn('CloudSyncHouseholdService.removeEmptyHousehold')(function* () {
                    if (!(yield* deleteHouseholdZone)) {
                        yield* stateStore.update({ isHouseholdCleanupPending: true });
                    }

                    yield* endHouseholdUnlocked(HouseholdEndModeEnum.KEEP_PERSONAL_COPY);
                }, locked),
                leaveHousehold: Effect.fn('CloudSyncHouseholdService.leaveHousehold')(function* () {
                    if (state.isSwitched()) {
                        const person = yield* ownService.findPerson;

                        yield* deleteCopies(name => name === person);
                        yield* transport.syncNow(ICloudSyncScope.SHARED);
                    }

                    yield* transport.leaveShare(state.householdZoneName()).pipe(
                        Effect.catchIf(
                            error => error.code === ICloudErrorCode.ZONE_NOT_FOUND || error.code === ICloudErrorCode.UNKNOWN_ITEM,
                            () => Effect.void
                        )
                    );
                    yield* endHouseholdUnlocked(HouseholdEndModeEnum.KEEP_PERSONAL_COPY);
                }, locked)
            };
        })
    }
) {
    static readonly layer = Layer.effect(CloudSyncHouseholdService, CloudSyncHouseholdService.make).pipe(
        Layer.provide([cloudSyncDomainLayer, CloudSyncSessionState.layer, CloudSyncOwnService.layer, CloudSyncDrainService.layer])
    );
}
