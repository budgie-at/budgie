import { HOUSEHOLD_SYNC_ZONE, SyncDatabaseScopeEnum, SyncZoneRegistryRepository, SyncZoneRoleEnum } from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Ref from 'effect/Ref';

import { isDefined, isEmptyArray, isNotEmptyArray, isNotEmptyString } from '@rnw-community/shared';

import { HouseholdEndModeEnum } from '../../household/enum/household-end-mode.enum';
import { HouseholdJoinStatusEnum } from '../../household/enum/household-join-status.enum';
import { HouseholdMembershipService } from '../../household/service/household-membership.service';
import { SyncFamilyCopyService } from '../../own/service/sync-family-copy.service';
import { ICloudAccountStatusEnum } from '../../transport/enum/icloud-account-status.enum';
import { ICloudErrorCode } from '../../transport/enum/icloud-error-code.enum';
import { ICloudParticipantAcceptanceStatus } from '../../transport/enum/icloud-participant-acceptance-status.enum';
import { ICloudShareChange } from '../../transport/enum/icloud-share-change.enum';
import { ICloudShareOutcome } from '../../transport/enum/icloud-share-outcome.enum';
import { ICloudSyncScope } from '../../transport/enum/icloud-sync-scope.enum';
import { CloudSyncTransportError } from '../error/cloud-sync-transport.error';
import { cloudSyncDomainLayer } from '../layer/cloud-sync-domain.layer';
import { CloudSyncHost } from '../port/cloud-sync-host.port';
import { CloudSyncStateStore } from '../port/cloud-sync-state-store.port';
import { CloudSyncTransport } from '../port/cloud-sync-transport.port';
import { isZoneGone } from '../utils/is-zone-gone.util';

import { CloudSyncDrainService } from './cloud-sync-drain.service';
import { CloudSyncOwnService } from './cloud-sync-own.service';
import { CloudSyncSessionState } from './cloud-sync-session-state.service';

import type { ICloudJoinedHousehold } from '../../transport/interface/icloud-joined-household.interface';
import type { ICloudShareAcceptedEvent } from '../../transport/interface/icloud-share-accepted-event.interface';
import type { ICloudShareChangedEvent } from '../../transport/interface/icloud-share-changed-event.interface';
import type { SyncZoneRegistryEntityInterface } from '@budgie/contracts';

export class CloudSyncHouseholdService extends Context.Service<CloudSyncHouseholdService>()(
    '@budgie/cloud-sync/CloudSyncHouseholdService',
    {
        make: Effect.gen(function* () {
            const transport = yield* CloudSyncTransport;
            const stateStore = yield* CloudSyncStateStore;
            const host = yield* CloudSyncHost;
            const zoneRegistryRepository = yield* SyncZoneRegistryRepository;
            const householdMembershipService = yield* HouseholdMembershipService;
            const familyCopyService = yield* SyncFamilyCopyService;
            const state = yield* CloudSyncSessionState;
            const drainService = yield* CloudSyncDrainService;
            const ownService = yield* CloudSyncOwnService;
            const scope = ICloudSyncScope.PRIVATE;
            const isUserRecordName = (participantId: string) => participantId.startsWith('_');
            const lostAccessCodes = new Set([
                ICloudErrorCode.SYNC_NOT_STARTED,
                ICloudErrorCode.ZONE_NOT_FOUND,
                ICloudErrorCode.USER_DELETED_ZONE,
                ICloudErrorCode.PERMISSION_FAILURE,
                ICloudErrorCode.UNKNOWN_ITEM
            ]);
            const { locked, patch, refreshZones } = state;
            const { drainUnlocked, triggerSyncNow } = drainService;

            const endHouseholdUnlocked = Effect.fnUntraced(function* (mode: HouseholdEndModeEnum) {
                const current = yield* Ref.get(state.session);

                if (current.isSharedEngineRunning) {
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

                state.forgetSent(HOUSEHOLD_SYNC_ZONE, state.sentCopies);
                state.engineRuns.delete(ICloudSyncScope.SHARED);
                state.failedBatches.delete(ICloudSyncScope.SHARED);
                state.invalidateRead(ICloudSyncScope.SHARED);

                if (state.isSwitched()) {
                    yield* familyCopyService.forget();
                    yield* zoneRegistryRepository.remove(HOUSEHOLD_SYNC_ZONE);
                } else {
                    yield* mode === HouseholdEndModeEnum.KEEP_PERSONAL_COPY
                        ? householdMembershipService.keepPersonalCopy()
                        : householdMembershipService.dropHouseholdData();
                }

                yield* stateStore.update({ sharedStateSerialization: null, householdOwnerDisplayName: null });
                yield* patch({ isSharedEngineRunning: false });

                if (current.isHouseholdReconciling) {
                    yield* state.finishReconciliation({ isHouseholdReconciling: false });
                }

                yield* refreshZones();
                state.pausedLabels.delete(HOUSEHOLD_SYNC_ZONE);
                yield* host.publishJoin(HouseholdJoinStatusEnum.NONE, null);
                yield* host.bumpHouseholdRefresh;

                if (current.isSharedEngineRunning && current.isReconciling && current.isInitialFetchComplete && !current.isFetching) {
                    yield* triggerSyncNow(scope);
                }

                if (mode === HouseholdEndModeEnum.KEEP_PERSONAL_COPY) {
                    yield* drainUnlocked();
                }
            });

            const ignoreLostAccess = (error: CloudSyncTransportError) =>
                lostAccessCodes.has(error.code) ? Effect.void : Effect.fail(error);

            const isHouseholdShareActive = ({
                role,
                zoneName,
                ownerName
            }: Pick<SyncZoneRegistryEntityInterface, 'role' | 'zoneName' | 'ownerName'>) =>
                (role === SyncZoneRoleEnum.OWNER
                    ? Effect.map(transport.findOwnedHousehold(zoneName), isDefined)
                    : Effect.map(transport.findJoinedHousehold(zoneName), joined => joined?.ownerName === ownerName)
                ).pipe(Effect.catchIf(isZoneGone, () => Effect.succeed(false)));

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

                if (isRestoring && !(yield* isHouseholdShareActive(household).pipe(Effect.orElseSucceed(() => true)))) {
                    yield* endHouseholdUnlocked(HouseholdEndModeEnum.DROP);

                    return;
                }

                yield* refreshPrivateOwnerName();
                const sharedStateSerialization = isRestoring ? null : (yield* stateStore.read).sharedStateSerialization;

                yield* stateStore.update({ sharedStateSerialization });
                state.engineRuns.set(ICloudSyncScope.SHARED, {});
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

            const isBoundAccount = Effect.gen(function* () {
                const { status, userRecordName } = yield* transport.getAccountStatus;
                const { boundUserRecordName } = yield* stateStore.read;

                return status === ICloudAccountStatusEnum.AVAILABLE && [null, userRecordName].includes(boundUserRecordName);
            });

            const notReadyError = CloudSyncTransportError.make({
                code: ICloudErrorCode.SERVICE_BUSY,
                message: 'the family zone is not ready'
            });

            const endOwnedHousehold = Effect.suspend(() =>
                state.zones.get(HOUSEHOLD_SYNC_ZONE)?.role === SyncZoneRoleEnum.OWNER
                    ? endHouseholdUnlocked(HouseholdEndModeEnum.KEEP_PERSONAL_COPY)
                    : Effect.void
            );

            const isOwnShareActive = Effect.suspend(() => Effect.map(transport.findOwnedHousehold(state.householdZoneName()), isDefined));

            const deleteFormerHousehold = Effect.gen(function* () {
                yield* endOwnedHousehold;

                if (yield* isOwnShareActive) {
                    return false;
                }

                yield* transport.deleteZone(scope, state.householdZoneName()).pipe(Effect.catchIf(isZoneGone, () => Effect.void));

                return true;
            });

            const finishHouseholdCleanupUnlocked = Effect.fnUntraced(
                function* () {
                    if (!(yield* stateStore.read).isHouseholdCleanupPending) {
                        return true;
                    }

                    if (!(yield* isBoundAccount)) {
                        return false;
                    }

                    const isDeleted = !(yield* isOwnShareActive) && (yield* deleteFormerHousehold);

                    if (!isDeleted && !state.zones.has(HOUSEHOLD_SYNC_ZONE)) {
                        yield* stateStore.update({ stateSerialization: null });
                        if ((yield* Ref.get(state.session)).isEngineRunning) {
                            state.failedBatches.add(scope);
                        }
                    }

                    yield* stateStore.update({ isHouseholdCleanupPending: false });

                    return true;
                },
                Effect.catchTags({ CloudSyncTransportError: () => Effect.succeed(false) })
            );

            const registerJoinedHouseholdUnlocked = Effect.fnUntraced(function* (zone: ICloudJoinedHousehold) {
                if (!(yield* finishHouseholdCleanupUnlocked())) {
                    return;
                }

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

                const current = yield* Ref.get(state.session);

                if (current.isReconciling) {
                    yield* patch({ isHouseholdReconciling: true });
                }

                if (current.isEngineRunning) {
                    yield* startSharedEngineUnlocked(current.isReconciling);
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

            const joinHousehold = Effect.fnUntraced(function* (joined: ICloudJoinedHousehold) {
                yield* registerJoinedHouseholdUnlocked(joined);
                yield* publishJoinedUnlocked(joined);
            });

            const discover = function* () {
                if (!(yield* finishHouseholdCleanupUnlocked())) {
                    return yield* notReadyError;
                }

                const existing = yield* zoneRegistryRepository.findByLabel(HOUSEHOLD_SYNC_ZONE);

                if (isDefined(existing)) {
                    return;
                }

                if (yield* isOwnShareActive) {
                    yield* state.registerPrivateZone(HOUSEHOLD_SYNC_ZONE, state.householdZoneName());
                    yield* refreshZones();
                    yield* refreshPrivateOwnerName();
                    yield* drainUnlocked();
                    yield* host.bumpHouseholdRefresh;

                    return;
                }

                const joined = yield* transport.findJoinedHousehold(state.householdZoneName());

                if (isDefined(joined)) {
                    yield* joinHousehold(joined);
                }
            };

            const discoverHouseholdUnlocked = Effect.fnUntraced(
                discover,
                Effect.catchTag('CloudSyncTransportError', () => Effect.void)
            );

            const prepareHouseholdZone = Effect.fnUntraced(function* () {
                if (!(yield* finishHouseholdCleanupUnlocked()) || (state.isSwitched() && !(yield* isBoundAccount))) {
                    return yield* notReadyError;
                }

                if (state.isSwitched() && !(yield* isOwnShareActive)) {
                    yield* deleteFormerHousehold;
                }
            }, locked);

            const removeFormerMembersUnlocked = Effect.fnUntraced(
                function* () {
                    const people =
                        state.isSwitched() && state.zones.get(HOUSEHOLD_SYNC_ZONE)?.role === SyncZoneRoleEnum.OWNER
                            ? yield* familyCopyService.findOtherPeople()
                            : [];

                    if (isEmptyArray(people)) {
                        return;
                    }

                    const accepted = (yield* transport.getShareParticipants(state.householdZoneName()))
                        .filter(({ acceptanceStatus }) => acceptanceStatus === ICloudParticipantAcceptanceStatus.ACCEPTED)
                        .map(({ participantId }) => participantId);

                    const former = people.filter(person => !accepted.includes(person));

                    if (isNotEmptyArray(former) && isNotEmptyArray(accepted) && accepted.every(isUserRecordName)) {
                        yield* ownService.deleteCopiesOf(former);
                    }
                },
                Effect.catchTags({ CloudSyncTransportError: () => Effect.void })
            );

            return {
                endHouseholdUnlocked,
                joinHousehold,
                isHouseholdShareActive,
                refreshPrivateOwnerName,
                startSharedEngineUnlocked,
                discoverForRestore: Effect.gen(discover),
                discoverHouseholdUnlocked,
                finishHouseholdCleanupUnlocked,
                discoverHousehold: locked(discoverHouseholdUnlocked()),
                removeFormerMembersUnlocked,
                participants: Effect.suspend(() => transport.getShareParticipants(state.householdZoneName())),
                removeParticipant: Effect.fn('CloudSyncHouseholdService.removeParticipant')(function* (participantId: string) {
                    if (state.isSwitched() && isUserRecordName(participantId)) {
                        yield* ownService.removePerson(participantId);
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

                    yield* locked(joinHousehold(event));
                }),
                handleShareChanged: Effect.fn('CloudSyncHouseholdService.handleShareChanged')(function* (event: ICloudShareChangedEvent) {
                    const household = state.zones.get(HOUSEHOLD_SYNC_ZONE);
                    const isMine = household?.role === SyncZoneRoleEnum.OWNER && household.zoneName === event.zoneName;

                    if (isMine && event.change === ICloudShareChange.STOPPED) {
                        yield* stateStore.update({ isHouseholdCleanupPending: true });
                        yield* finishHouseholdCleanupUnlocked();
                    } else {
                        yield* event.change === ICloudShareChange.SAVED ? discoverHouseholdUnlocked() : Effect.void;
                        yield* host.bumpHouseholdRefresh;
                    }
                }, locked),
                invite: Effect.fn('CloudSyncHouseholdService.invite')(function* () {
                    yield* prepareHouseholdZone();
                    yield* transport.createHouseholdShare(state.householdZoneName());
                }),
                stopHouseholdSharing: Effect.fn('CloudSyncHouseholdService.stopHouseholdSharing')(function* () {
                    if (!(yield* isBoundAccount)) {
                        return yield* notReadyError;
                    }

                    yield* stateStore.update({ isHouseholdCleanupPending: true });
                    yield* transport.stopSharing(state.householdZoneName());
                    yield* endOwnedHousehold;
                    yield* finishHouseholdCleanupUnlocked();
                }, locked),
                leaveHousehold: Effect.fn('CloudSyncHouseholdService.leaveHousehold')(function* () {
                    if (state.isSwitched()) {
                        yield* ownService.removeMe.pipe(Effect.catchTag('CloudSyncTransportError', ignoreLostAccess));
                    }

                    yield* transport
                        .leaveShare(state.householdZoneName())
                        .pipe(Effect.catchTag('CloudSyncTransportError', ignoreLostAccess));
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
