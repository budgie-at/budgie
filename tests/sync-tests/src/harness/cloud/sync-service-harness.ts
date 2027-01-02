import { cloudSyncHostLayer } from '@app/cloud-sync/layer/cloud-sync-host.layer';
import {
    CLOUD_SYNC_RECORDS,
    CloudSyncHost,
    CloudSyncDatabaseChanges,
    ICloudAccountStatusEnum,
    cloudSyncDomainLayer,
    CloudSyncInstallId,
    SyncAutomationService,
    CloudSyncRestorePhaseEnum,
    CloudSyncTransportError,
    BankOwnershipService,
    SyncDeviceService,
    CloudSyncSafetyCopy,
    CloudSyncStateStore,
    CloudSyncTransport,
    CloudSyncService,
    CloudSyncEngineService,
    CloudSyncFetchService,
    CloudSyncHouseholdService,
    CloudSyncSentService,
    CloudSyncSessionState,
    ICloudErrorCode,
    ICloudSyncScope
} from '@budgie/cloud-sync';
import {
    BankIntegrationRepository,
    Db,
    HOUSEHOLD_SYNC_ZONE,
    SyncIdentityRepository,
    SyncRepository,
    SyncResetRepository,
    SyncZoneRoleEnum
} from '@budgie/contracts';
import * as Effect from 'effect/Effect';
import * as Latch from 'effect/Latch';
import * as Layer from 'effect/Layer';
import * as Reactivity from 'effect/reactivity/Reactivity';
import * as Stream from 'effect/Stream';

import { isDefined, isEmptyArray } from '@rnw-community/shared';

import { testDb } from '../scenario/test-db';
import { seed } from '../seed/seed';

import type {
    ICloudAccountStatusResult,
    ICloudFetchedChangesEvent,
    ICloudFetchedRecord,
    ICloudJoinedHousehold,
    ICloudOwnedHousehold,
    ICloudRecordId,
    ICloudRecordPayload,
    ICloudScopedEvent,
    ICloudSentChangesEvent,
    ICloudShareParticipant,
    ICloudZoneInventoryRecord,
    SyncApplyResultInterface,
    CloudSyncStateInterface
} from '@budgie/cloud-sync';
import type { DB } from '@budgie/contracts';

export const INSTALL_ID = 'install-a';

interface FakeTransportCallsInterface {
    readonly started: (string | null)[];
    stopped: number;
    isRunning: boolean;
    readonly savedBatches: ICloudRecordPayload[][];
    readonly deletedBatches: ICloudRecordId[][];
    readonly deletedZones: string[];
    readonly ensuredZones: string[];
    inventoryRequests: number;
    readonly sharedStarted: (string | null)[];
    sharedStopped: number;
    readonly sharedSavedBatches: ICloudRecordPayload[][];
    readonly sharedDeletedBatches: ICloudRecordId[][];
    readonly createdShares: string[];
    readonly stoppedShares: string[];
    readonly leftShares: string[];
    readonly removedParticipants: string[];
    readonly syncedScopes: ICloudSyncScope[];
}

interface FakeTransportBehaviorInterface {
    accountStatus: ICloudAccountStatusResult;
    zoneMeta: ICloudFetchedRecord | null;
    zoneInventory: readonly ICloudZoneInventoryRecord[];
    sharedZoneInventory: readonly ICloudZoneInventoryRecord[] | null;
    isInventoryFailing: boolean;
    failingInventoryZone: string | null;
    inventoryError: ICloudErrorCode;
    isSaveFailing: boolean;
    isDeleteFailing: boolean;
    isParticipantLookupFailing: boolean;
    isStateInvalid: boolean;
    syncNowError: ICloudErrorCode | null;
    syncNowErrorScope: ICloudSyncScope | null;
    participants: readonly ICloudShareParticipant[];
    joinedHousehold: ICloudJoinedHousehold | null;
    ownedHousehold: ICloudOwnedHousehold | null;
    accountStatusGate: { readonly reached: Latch.Latch; readonly release: Latch.Latch } | null;
}

const makeFakeTransport = (database: DB) => {
    const calls: FakeTransportCallsInterface = {
        started: [],
        stopped: 0,
        isRunning: false,
        savedBatches: [],
        deletedBatches: [],
        deletedZones: [],
        ensuredZones: [],
        inventoryRequests: 0,
        sharedStarted: [],
        sharedStopped: 0,
        sharedSavedBatches: [],
        sharedDeletedBatches: [],
        createdShares: [],
        stoppedShares: [],
        leftShares: [],
        removedParticipants: [],
        syncedScopes: []
    };
    const behavior: FakeTransportBehaviorInterface = {
        accountStatus: { status: ICloudAccountStatusEnum.AVAILABLE, userRecordName: 'user-a' },
        zoneMeta: null,
        zoneInventory: [],
        sharedZoneInventory: null,
        isInventoryFailing: false,
        failingInventoryZone: null,
        inventoryError: ICloudErrorCode.NETWORK_UNAVAILABLE,
        isSaveFailing: false,
        isDeleteFailing: false,
        isParticipantLookupFailing: false,
        isStateInvalid: false,
        syncNowError: null,
        syncNowErrorScope: null,
        participants: [],
        joinedHousehold: null,
        ownedHousehold: null,
        accountStatusGate: null
    };

    const participants = Effect.suspend(() =>
        behavior.isParticipantLookupFailing
            ? Effect.fail(CloudSyncTransportError.make({ code: ICloudErrorCode.NETWORK_UNAVAILABLE, message: 'offline' }))
            : Effect.succeed(behavior.participants)
    );
    const registeredShare = Effect.gen(function* () {
        if (isEmptyArray(yield* participants) || isDefined(behavior.ownedHousehold) || isDefined(behavior.joinedHousehold)) {
            return null;
        }

        return yield* database.query.SyncZoneRegistryEntityTable.findFirst({ where: { zoneLabel: HOUSEHOLD_SYNC_ZONE } }).pipe(
            Effect.orDie
        );
    });

    const layer = Layer.succeed(CloudSyncTransport, {
        events: Stream.empty,
        getAccountStatus: Effect.suspend(() => {
            const gate = behavior.accountStatusGate;

            return isDefined(gate)
                ? gate.reached.open.pipe(Effect.andThen(gate.release.await), Effect.andThen(Effect.sync(() => behavior.accountStatus)))
                : Effect.sync(() => behavior.accountStatus);
        }),
        startSync: (startScope: ICloudSyncScope, state: string | null) =>
            Effect.gen(function* () {
                if (startScope === ICloudSyncScope.SHARED) {
                    calls.sharedStarted.push(state);
                } else {
                    calls.started.push(state);
                    calls.isRunning = true;
                }
                if (behavior.isStateInvalid && state !== null) {
                    return yield* CloudSyncTransportError.make({ code: ICloudErrorCode.INVALID_STATE, message: 'invalid state' });
                }
            }),
        stopSync: (stopScope: ICloudSyncScope) =>
            Effect.sync(() => {
                if (stopScope === ICloudSyncScope.SHARED) {
                    calls.sharedStopped += 1;
                } else {
                    calls.stopped += 1;
                    calls.isRunning = false;
                }
            }),
        syncNow: ({ scope: syncScope }: ICloudScopedEvent) =>
            Effect.suspend(() => {
                calls.syncedScopes.push(syncScope);

                return isDefined(behavior.syncNowError) &&
                    (!isDefined(behavior.syncNowErrorScope) || behavior.syncNowErrorScope === syncScope)
                    ? Effect.fail(CloudSyncTransportError.make({ code: behavior.syncNowError, message: 'syncNow failed' }))
                    : Effect.void;
            }),
        ensureZone: (_scope: ICloudSyncScope, zoneName: string) =>
            Effect.sync(() => {
                calls.ensuredZones.push(zoneName);
            }),
        deleteZone: (_scope: ICloudSyncScope, zoneName: string) =>
            Effect.sync(() => {
                calls.deletedZones.push(zoneName);
                behavior.zoneMeta = null;
            }),
        fetchRecord: (_scope: ICloudSyncScope, zoneName: string) =>
            Effect.sync(() => (behavior.zoneMeta?.zoneName === zoneName ? behavior.zoneMeta : null)),
        fetchZoneInventory: (_scope: ICloudSyncScope, zoneName: string) =>
            Effect.suspend(() => {
                calls.inventoryRequests += 1;

                if (behavior.isInventoryFailing || behavior.failingInventoryZone === zoneName) {
                    return Effect.fail(CloudSyncTransportError.make({ code: behavior.inventoryError, message: 'inventory failed' }));
                }

                const isPersonal =
                    zoneName === CLOUD_SYNC_RECORDS.personalZoneName || zoneName.startsWith(CLOUD_SYNC_RECORDS.ownZonePrefix);

                return Effect.succeed(isPersonal ? behavior.zoneInventory : (behavior.sharedZoneInventory ?? behavior.zoneInventory));
            }),
        addPendingSaves: (saveScope: ICloudSyncScope, records: readonly ICloudRecordPayload[]) =>
            behavior.isSaveFailing
                ? Effect.fail(CloudSyncTransportError.make({ code: ICloudErrorCode.NETWORK_UNAVAILABLE, message: 'save failed' }))
                : Effect.sync(() => {
                      (saveScope === ICloudSyncScope.SHARED ? calls.sharedSavedBatches : calls.savedBatches).push([...records]);
                  }),
        addPendingDeletes: (deleteScope: ICloudSyncScope, recordIds: readonly ICloudRecordId[]) =>
            behavior.isDeleteFailing
                ? Effect.fail(CloudSyncTransportError.make({ code: ICloudErrorCode.NETWORK_UNAVAILABLE, message: 'delete failed' }))
                : Effect.sync(() => {
                      (deleteScope === ICloudSyncScope.SHARED ? calls.sharedDeletedBatches : calls.deletedBatches).push([...recordIds]);
                  }),
        createHouseholdShare: (zoneName: string) =>
            Effect.sync(() => {
                calls.createdShares.push(zoneName);
            }),
        getShareParticipants: () => participants,
        findOwnedHousehold: zoneName =>
            Effect.map(registeredShare, zone => {
                const owned =
                    zone?.role === SyncZoneRoleEnum.OWNER ? { zoneName: zone.zoneName, shareRecordName: 'share' } : behavior.ownedHousehold;

                return owned?.zoneName === zoneName ? owned : null;
            }),
        findJoinedHousehold: zoneName =>
            Effect.map(registeredShare, zone => {
                const joined = zone?.role === SyncZoneRoleEnum.PARTICIPANT ? zone : behavior.joinedHousehold;

                return joined?.zoneName === zoneName ? joined : null;
            }),
        stopSharing: (zoneName: string) =>
            Effect.sync(() => {
                calls.stoppedShares.push(zoneName);
            }),
        leaveShare: (zoneName: string) =>
            Effect.sync(() => {
                calls.leftShares.push(zoneName);
            }),
        removeParticipant: (_zoneName: string, participantId: string) =>
            Effect.sync(() => {
                calls.removedParticipants.push(participantId);
            })
    });

    return { calls, behavior, layer };
};

const EMPTY_STATE: CloudSyncStateInterface = {
    boundUserRecordName: null,
    stateSerialization: null,
    sharedStateSerialization: null,
    resolvedLineageId: null,
    restorePhase: CloudSyncRestorePhaseEnum.NONE,
    isHouseholdCleanupPending: false,
    householdOwnerDisplayName: null
};

export const makeFakeAutomation = () => {
    const holder: { readonly results: SyncApplyResultInterface[]; readonly pendingSyncIds: string[][] } = {
        results: [],
        pendingSyncIds: []
    };
    const layer = Layer.succeed(SyncAutomationService, {
        afterApply: (result: SyncApplyResultInterface) =>
            Effect.gen(function* () {
                const { $client } = yield* Db;
                const pending = yield* $client
                    .unsafe<{ readonly syncId: string }>('SELECT sync_id AS syncId FROM sync_outbox')
                    .pipe(Effect.orDie);

                holder.results.push(result);
                holder.pendingSyncIds.push(pending.map(({ syncId }) => syncId));

                return { consolidated: 0, ruleTransactionCount: 0, embeddingQueuedCount: 0, isRecurringDetected: false };
            })
    });

    return { holder, layer };
};

export const makeFakeStateStore = () => {
    const holder: { state: CloudSyncStateInterface } = {
        state: { ...EMPTY_STATE }
    };
    const layer = Layer.succeed(CloudSyncStateStore, {
        read: Effect.sync(() => holder.state),
        update: (patch: Partial<CloudSyncStateInterface>) =>
            Effect.sync(() => {
                holder.state = { ...holder.state, ...patch };
            }),
        clear: Effect.sync(() => {
            holder.state = { ...EMPTY_STATE };
        })
    });

    return { holder, layer };
};

const makeFakeSafetyCopy = () => {
    const holder = { created: 0 };
    const layer = Layer.succeed(CloudSyncSafetyCopy, {
        create: Effect.sync(() => {
            holder.created += 1;
        }),
        createForSwitch: Effect.sync(() => {
            holder.created += 1;
        })
    });

    return { holder, layer };
};

export const makeSyncServiceLayer = (options: {
    readonly ports: Layer.Layer<CloudSyncTransport | CloudSyncStateStore | CloudSyncSafetyCopy | SyncAutomationService>;
    readonly host: Layer.Layer<CloudSyncHost>;
    readonly installId: string;
}) => {
    const installIdLayer = Layer.succeed(CloudSyncInstallId, Effect.succeed(options.installId));
    const dependencies = Layer.mergeAll(
        options.ports,
        cloudSyncDomainLayer.pipe(Layer.provide([options.host, options.ports])),
        SyncRepository.layer,
        BankIntegrationRepository.layer,
        SyncIdentityRepository.layer,
        SyncResetRepository.layer,
        BankOwnershipService.layer.pipe(Layer.provide(installIdLayer)),
        SyncDeviceService.layer.pipe(Layer.provide(installIdLayer)),
        options.host,
        Layer.succeed(CloudSyncDatabaseChanges, Stream.never)
    ).pipe(Layer.provide(Reactivity.layer), Layer.provideMerge(installIdLayer));

    return Layer.mergeAll(
        CloudSyncService.layer,
        CloudSyncEngineService.layer,
        CloudSyncFetchService.layer,
        CloudSyncHouseholdService.layer,
        CloudSyncSentService.layer,
        CloudSyncSessionState.layer
    ).pipe(Layer.provideMerge(dependencies));
};

export const makeSyncServiceContext = (database: DB = testDb, store = makeFakeStateStore()) => {
    const foregroundHandled = Latch.makeUnsafe();
    const foregroundHostLayer = Layer.effect(
        CloudSyncHost,
        Effect.map(CloudSyncHost, host => ({
            ...host,
            isForeground: Effect.succeed(false),
            foregroundChanges: Stream.fromIterable([true, false]),
            bumpHouseholdRefresh: host.bumpHouseholdRefresh.pipe(Effect.andThen(foregroundHandled.open))
        }))
    ).pipe(Layer.provide(cloudSyncHostLayer));
    const transport = makeFakeTransport(database);
    const safetyCopy = makeFakeSafetyCopy();
    const automation = makeFakeAutomation();
    const layer = makeSyncServiceLayer({
        ports: Layer.mergeAll(transport.layer, store.layer, safetyCopy.layer, automation.layer),
        host: foregroundHostLayer,
        installId: INSTALL_ID
    });

    const run = <A, E>(effect: Effect.Effect<A, E, Layer.Success<typeof layer> | Db>) =>
        Effect.andThen(
            isDefined(store.holder.state.resolvedLineageId)
                ? Effect.void
                : database.$client.unsafe('UPDATE settings SET lineage_id = NULL'),
            effect
        ).pipe(Effect.provide(layer), Effect.provideService(Db, database));

    return { transport, store, safetyCopy, automation, run, foregroundHandled };
};

export const sentEvent = (patch: Partial<ICloudSentChangesEvent> = {}): ICloudSentChangesEvent => ({
    scope: ICloudSyncScope.PRIVATE,
    savedRecords: [],
    failedSaves: [],
    deletedRecords: [],
    failedDeletes: [],
    ...patch
});

export const savedFrom = (payloads: readonly ICloudRecordPayload[], systemFields: string): ICloudSentChangesEvent['savedRecords'] =>
    payloads.map(({ zoneName, ownerName, recordName, recordType }) => ({ zoneName, ownerName, recordName, recordType, systemFields }));

export const metaWith = (lineageId: string): ICloudFetchedRecord => ({
    zoneName: 'Personal',
    ownerName: '__defaultOwner__',
    recordName: 'sync-meta',
    recordType: 'SyncMeta',
    systemFields: 'system-meta',
    schemaVersion: 1,
    encryptedFields: { lineageId }
});

export const fetchedEvent = (records: readonly ICloudFetchedRecord[] = []): ICloudFetchedChangesEvent => ({
    scope: ICloudSyncScope.PRIVATE,
    records,
    deletions: [],
    changedShares: []
});

type SyncServiceContext = ReturnType<typeof makeSyncServiceContext>;

export const syncService = Effect.gen(function* () {
    const service = yield* CloudSyncService;
    const fetchService = yield* CloudSyncFetchService;
    const sentService = yield* CloudSyncSentService;
    const engineService = yield* CloudSyncEngineService;
    const householdService = yield* CloudSyncHouseholdService;
    const { stampEvent } = yield* CloudSyncSessionState;

    return {
        ...service,
        stampEvent,
        stopEngine: engineService.stopEngineUnlocked(),
        handleFetchedChanges: fetchService.handleFetchedChanges,
        handleStateSerialization: fetchService.handleStateSerialization,
        handleWillFetch: fetchService.handleWillFetch,
        handleDidFetch: fetchService.handleDidFetch,
        handleSentChanges: sentService.handleSentChanges,
        handleZoneChange: engineService.handleZoneChange,
        handleShareAccepted: householdService.handleShareAccepted,
        handleShareChanged: householdService.handleShareChanged,
        handleAccountChange: engineService.handleAccountChange,
        invite: householdService.invite,
        stopHouseholdSharing: householdService.stopHouseholdSharing,
        removeParticipant: householdService.removeParticipant
    };
});

export type SyncServiceType = Effect.Success<typeof syncService>;

export const runSyncService = <A, E>(
    body: (
        context: SyncServiceContext,
        service: SyncServiceType
    ) => Effect.Effect<A, E, Effect.Services<Parameters<SyncServiceContext['run']>[0]>>
) => {
    const context = makeSyncServiceContext();

    return context.run(
        Effect.gen(function* () {
            const service = yield* syncService;

            return yield* body(context, service);
        })
    );
};

export const readOutboxCount = testDb.$client
    .unsafe<{ readonly total: number }>('SELECT COUNT(*) AS total FROM sync_outbox')
    .pipe(Effect.map(([row]) => row.total));

export const readAccountCount = testDb.$client
    .unsafe<{ readonly total: number }>('SELECT COUNT(*) AS total FROM accounts')
    .pipe(Effect.map(([row]) => row.total));

export const matchZoneLineage = (context: SyncServiceContext) =>
    Effect.gen(function* () {
        context.transport.behavior.zoneMeta = metaWith(yield* (yield* SyncIdentityRepository).ensureLineageId());
    });

export const reconfigureAndAcknowledgeMeta = (context: SyncServiceContext, service: SyncServiceType) =>
    Effect.gen(function* () {
        yield* service.reconfigure;
        yield* service.handleSentChanges(sentEvent({ savedRecords: savedFrom(context.transport.calls.savedBatches[0], 'system-meta') }));
    });

export const flattenBatches = (batches: readonly (readonly ICloudRecordPayload[])[]) => batches.flat();

export const failedSaveOf = (
    payload: ICloudRecordPayload,
    code: ICloudErrorCode,
    message: string,
    serverRecord: ICloudSentChangesEvent['failedSaves'][number]['serverRecord']
) => ({
    zoneName: payload.zoneName,
    ownerName: payload.ownerName,
    recordName: payload.recordName,
    recordType: payload.recordType,
    code,
    isRetried: code === ICloudErrorCode.SERVICE_BUSY || code === ICloudErrorCode.NETWORK_UNAVAILABLE,
    message,
    serverRecord
});

export const syncAccount = (context: SyncServiceContext, service: SyncServiceType, title: string) =>
    Effect.gen(function* () {
        yield* reconfigureAndAcknowledgeMeta(context, service);
        const account = yield* seed.account({ title });
        yield* service.drain;
        yield* service.handleSentChanges(
            sentEvent({ savedRecords: savedFrom(flattenBatches(context.transport.calls.savedBatches).slice(1), 'saved') })
        );

        return account;
    });
