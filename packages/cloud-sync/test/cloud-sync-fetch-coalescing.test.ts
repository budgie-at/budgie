import { makeTestDbLayer } from '@budgie-at/test-kit';
import { Db, HOUSEHOLD_SYNC_ZONE, PERSONAL_SYNC_ZONE, SyncRecordRepository, SyncZoneRegistryRepository } from '@budgie/contracts';
import { expect, it } from '@effect/vitest';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';

import { SyncPendingRepository } from '../src/apply/repository/sync-pending.repository';
import { SyncApplyService } from '../src/apply/service/sync-apply.service';
import { SyncAutomationService } from '../src/automation/service/sync-automation.service';
import { CloudSyncRestorePhaseEnum } from '../src/engine/enum/cloud-sync-restore-phase.enum';
import { CloudSyncStatusEnum } from '../src/engine/enum/cloud-sync-status.enum';
import { CloudSyncHost } from '../src/engine/port/cloud-sync-host.port';
import { CloudSyncStateStore } from '../src/engine/port/cloud-sync-state-store.port';
import { CloudSyncTransport } from '../src/engine/port/cloud-sync-transport.port';
import { BankOwnershipService } from '../src/engine/service/bank-ownership.service';
import { CloudSyncDrainService } from '../src/engine/service/cloud-sync-drain.service';
import { CloudSyncEngineService } from '../src/engine/service/cloud-sync-engine.service';
import { CloudSyncFetchService } from '../src/engine/service/cloud-sync-fetch.service';
import { CloudSyncHouseholdService } from '../src/engine/service/cloud-sync-household.service';
import { CloudSyncOwnService } from '../src/engine/service/cloud-sync-own.service';
import { CloudSyncSessionState } from '../src/engine/service/cloud-sync-session-state.service';
import { CloudSyncSwitchService } from '../src/engine/service/cloud-sync-switch.service';
import { SyncRestoreReconciliationService } from '../src/reconciliation/service/sync-restore-reconciliation.service';
import { ICloudSyncScope } from '../src/transport/enum/icloud-sync-scope.enum';

import type { SyncApplyResultInterface } from '../src/apply/interface/sync-apply-result.interface';
import type { SyncOwnerTransferRetryInterface } from '../src/apply/interface/sync-owner-transfer-retry.interface';
import type { CloudSyncStateInterface } from '../src/engine/interface/cloud-sync-state.interface';
import type { CloudSyncStatusInterface } from '../src/engine/interface/cloud-sync-status.interface';
import type { ICloudFetchedChangesEvent } from '../src/transport/interface/icloud-fetched-changes-event.interface';

const makeBatchResult = (patch: Partial<SyncApplyResultInterface>): SyncApplyResultInterface => ({
    ownerTransferRetries: [],
    touched: {},
    touchedRows: {},
    deleted: {},
    accountIds: [],
    replayedSyncIds: [],
    replayedAccountIds: [],
    heldBack: 0,
    skipped: 0,
    rejected: [],
    pausedZones: [],
    reenqueued: [],
    merged: [],
    ...patch
});

const makeFetchedEvent = (scope: ICloudSyncScope = ICloudSyncScope.PRIVATE): ICloudFetchedChangesEvent => ({
    scope,
    records: [],
    deletions: [],
    changedShares: []
});

const makeTestContext = (resultsQueue: SyncApplyResultInterface[], failBatchIndex: number | null = null) => {
    const afterApplyCalls: SyncApplyResultInterface[] = [];
    const ownerTransferCalls: (readonly SyncOwnerTransferRetryInterface[])[] = [];
    const publishedStatuses: CloudSyncStatusInterface[] = [];
    const stateStoreUpdates: Partial<CloudSyncStateInterface>[] = [];
    const callOrder: string[] = [];
    const applyModes: (boolean | undefined)[] = [];
    const awaitedZones: (readonly string[])[] = [];
    let applyCount = 0;
    let drainCalls = 0;

    const hostLayer = Layer.mock(CloudSyncHost, {
        deviceName: 'test-device',
        withAsyncSql: effect => effect,
        publishStatus: status =>
            Effect.sync(() => {
                publishedStatuses.push(status);
            }),
        publishHousehold: () => Effect.void,
        publishHouseholdOwnerName: () => Effect.void,
        bumpHouseholdRefresh: Effect.void
    });
    const dbLayer = makeTestDbLayer(null);
    const stateStoreLayer = Layer.mock(CloudSyncStateStore, {
        read: Effect.succeed({
            boundUserRecordName: null,
            stateSerialization: null,
            sharedStateSerialization: null,
            resolvedLineageId: null,
            restorePhase: CloudSyncRestorePhaseEnum.NONE,
            isHouseholdCleanupPending: false,
            householdOwnerDisplayName: null
        }),
        update: patch =>
            Effect.sync(() => {
                callOrder.push('stateStore.update');
                stateStoreUpdates.push(patch);
            })
    });
    const zoneRegistryLayer = Layer.mock(SyncZoneRegistryRepository, {
        upsert: () => Effect.void,
        findAll: Effect.succeed([])
    });
    const sessionStateLayer = CloudSyncSessionState.layer.pipe(
        Layer.provide(Layer.mergeAll(hostLayer, stateStoreLayer, zoneRegistryLayer))
    );
    const applyLayer = Layer.mock(SyncApplyService, {
        apply: (_batch, isFetching) =>
            Effect.suspend(() => {
                applyModes.push(isFetching);
                const currentIndex = applyCount;
                applyCount += 1;

                return currentIndex === failBatchIndex
                    ? Effect.die('apply failed')
                    : Effect.sync(() => resultsQueue.shift() ?? makeBatchResult({}));
            }),
        applyAwaited: syncZones =>
            Effect.sync(() => {
                awaitedZones.push(syncZones);
            }),
        enqueueOwnerTransfers: retries =>
            Effect.sync(() => {
                callOrder.push('enqueueOwnerTransfers');
                ownerTransferCalls.push(retries);
            }),
        findPausedZones: Effect.succeed([])
    });
    const automationLayer = Layer.mock(SyncAutomationService, {
        afterApply: result =>
            Effect.sync(() => {
                callOrder.push('afterApply');
                afterApplyCalls.push(result);

                return { consolidated: 0, ruleTransactionCount: 0, embeddingQueuedCount: 0, isRecurringDetected: false };
            })
    });
    const transportLayer = Layer.mock(CloudSyncTransport, {
        fetchZoneInventory: () => Effect.succeed([])
    });
    const recordRepoLayer = Layer.mock(SyncRecordRepository, {
        find: () => Effect.undefined
    });
    const reconciliationLayer = Layer.mock(SyncRestoreReconciliationService, {
        complete: () => Effect.succeed([])
    });
    const bankOwnershipLayer = Layer.mock(BankOwnershipService, {
        evaluate: () => Effect.void
    });
    const drainLayer = Layer.mock(CloudSyncDrainService, {
        drainUnlocked: () =>
            Effect.sync(() => {
                drainCalls += 1;
            }),
        storeSideRecord: () => Effect.void
    });
    const householdLayer = Layer.mock(CloudSyncHouseholdService, {
        isHouseholdShareActive: () => Effect.succeed(false),
        endHouseholdUnlocked: () => Effect.void,
        removeFormerMembersUnlocked: () => Effect.void
    });
    const ownLayer = Layer.mock(CloudSyncOwnService, {
        receive: () => Effect.succeed(makeBatchResult({}))
    });
    const switchLayer = Layer.mock(CloudSyncSwitchService, {
        advanceUnlocked: () => Effect.void
    });
    const fetchLayer = Layer.effect(CloudSyncFetchService, CloudSyncFetchService.make).pipe(
        Layer.provide(
            Layer.mergeAll(
                transportLayer,
                stateStoreLayer,
                hostLayer,
                applyLayer,
                recordRepoLayer,
                SyncPendingRepository.layer,
                Layer.mock(CloudSyncEngineService, {}),
                reconciliationLayer,
                bankOwnershipLayer,
                automationLayer,
                sessionStateLayer,
                drainLayer,
                householdLayer,
                ownLayer,
                switchLayer
            )
        ),
        Layer.provideMerge(Layer.merge(dbLayer, sessionStateLayer))
    );

    const run = <A, E>(
        body: (fetchService: Context.Service.Shape<typeof CloudSyncFetchService>) => Effect.Effect<A, E, Db | CloudSyncSessionState>
    ) => Effect.flatMap(CloudSyncFetchService, body).pipe(Effect.provide(fetchLayer), Effect.as({ afterApplyCalls, drainCalls }));

    return { afterApplyCalls, applyModes, callOrder, awaitedZones, ownerTransferCalls, publishedStatuses, stateStoreUpdates, run };
};

it.effect('coalesces afterApply across multi-batch PRIVATE fetch and merges every result field', () => {
    const context = makeTestContext([
        makeBatchResult({
            ownerTransferRetries: [{ linkId: 'link-1', zone: PERSONAL_SYNC_ZONE }],
            touched: { Transaction: ['tx-1'], Account: ['acc-1'] },
            touchedRows: { transactions: ['tx-1'], accounts: ['acc-1'] },
            deleted: { Transaction: ['tx-del-1'] },
            accountIds: [1, 2],
            replayedSyncIds: ['tx-r-2'],
            replayedAccountIds: [7],
            heldBack: 5,
            skipped: 3,
            rejected: [{ recordType: 'Transaction', recordName: 'bad-1', reason: 'invalid' }],
            pausedZones: [{ syncZone: PERSONAL_SYNC_ZONE, requiredSchemaVersion: 2 }],
            reenqueued: [{ recordType: 'Transaction', syncZone: PERSONAL_SYNC_ZONE, syncId: 'tx-re-1', changedColumns: ['title'] }],
            merged: [{ recordType: 'RecurringSeries', keptSyncId: 'rs-1', droppedSyncIds: ['rs-2'] }]
        }),
        makeBatchResult({
            ownerTransferRetries: [
                { linkId: 'link-1', zone: PERSONAL_SYNC_ZONE },
                { linkId: 'link-2', zone: PERSONAL_SYNC_ZONE }
            ],
            touched: { Transaction: ['tx-2'] },
            touchedRows: { transactions: ['tx-2'], recurring_series: ['rs-1'] },
            deleted: { Transaction: ['tx-del-2'] },
            accountIds: [2, 3],
            heldBack: 2,
            skipped: 4,
            rejected: [{ recordType: 'Category', recordName: 'bad-2', reason: 'schema' }],
            pausedZones: [{ syncZone: PERSONAL_SYNC_ZONE, requiredSchemaVersion: 2 }],
            reenqueued: [{ recordType: 'Transaction', syncZone: PERSONAL_SYNC_ZONE, syncId: 'tx-re-1', changedColumns: ['comment'] }],
            merged: []
        }),
        makeBatchResult({
            touched: { Transaction: ['tx-3'] },
            touchedRows: { transactions: ['tx-3'] },
            accountIds: [4],
            replayedSyncIds: ['tx-r-1', 'tx-r-2'],
            replayedAccountIds: [8],
            heldBack: 0,
            skipped: 1,
            pausedZones: [],
            merged: [{ recordType: 'RecurringSeries', keptSyncId: 'rs-3', droppedSyncIds: ['rs-4'] }]
        })
    ]);

    return Effect.gen(function* () {
        yield* context.run(fetchService =>
            Effect.gen(function* () {
                yield* fetchService.handleWillFetch({ scope: ICloudSyncScope.PRIVATE });
                yield* fetchService.handleFetchedChanges(makeFetchedEvent());
                yield* fetchService.handleFetchedChanges(makeFetchedEvent());
                yield* fetchService.handleFetchedChanges(makeFetchedEvent());

                expect(context.afterApplyCalls).toHaveLength(0);

                yield* fetchService.handleDidFetch({ scope: ICloudSyncScope.PRIVATE });
            })
        );

        expect(context.afterApplyCalls).toHaveLength(1);
        expect(context.afterApplyCalls[0]).toEqual({
            ownerTransferRetries: [
                { linkId: 'link-1', zone: PERSONAL_SYNC_ZONE },
                { linkId: 'link-2', zone: PERSONAL_SYNC_ZONE }
            ],
            touched: { Account: ['acc-1'], Transaction: ['tx-1', 'tx-2', 'tx-3'] },
            touchedRows: {
                accounts: ['acc-1'],
                recurring_series: ['rs-1'],
                transactions: ['tx-1', 'tx-2', 'tx-3']
            },
            deleted: { Transaction: ['tx-del-1', 'tx-del-2'] },
            accountIds: [1, 2, 3, 4],
            replayedSyncIds: ['tx-r-1', 'tx-r-2'],
            replayedAccountIds: [7, 8],
            heldBack: 0,
            skipped: 8,
            rejected: [
                { recordType: 'Transaction', recordName: 'bad-1', reason: 'invalid' },
                { recordType: 'Category', recordName: 'bad-2', reason: 'schema' }
            ],
            pausedZones: [],
            reenqueued: [
                {
                    recordType: 'Transaction',
                    syncZone: PERSONAL_SYNC_ZONE,
                    syncId: 'tx-re-1',
                    changedColumns: ['comment', 'title']
                }
            ],
            merged: [
                { recordType: 'RecurringSeries', keptSyncId: 'rs-1', droppedSyncIds: ['rs-2'] },
                { recordType: 'RecurringSeries', keptSyncId: 'rs-3', droppedSyncIds: ['rs-4'] }
            ]
        });
    });
});

it.effect('invokes afterApply immediately for direct handleFetchedChanges without handleWillFetch', () => {
    const context = makeTestContext([
        makeBatchResult({ touchedRows: { transactions: ['tx-a'] }, accountIds: [10] }),
        makeBatchResult({ touchedRows: { transactions: ['tx-b'] }, accountIds: [20] })
    ]);

    return Effect.gen(function* () {
        yield* context.run(fetchService =>
            Effect.gen(function* () {
                yield* fetchService.handleFetchedChanges(makeFetchedEvent());
                yield* fetchService.handleFetchedChanges(makeFetchedEvent());
            })
        );

        expect(context.afterApplyCalls).toHaveLength(2);
        expect(context.afterApplyCalls.map(call => call.touchedRows)).toEqual([{ transactions: ['tx-a'] }, { transactions: ['tx-b'] }]);
    });
});

it.effect('keeps SHARED fetches immediate and does not flush PRIVATE pending automation on SHARED didFetch', () => {
    const context = makeTestContext([
        makeBatchResult({ touchedRows: { transactions: ['tx-private-1'] } }),
        makeBatchResult({ touchedRows: { transactions: ['tx-shared'] } }),
        makeBatchResult({ touchedRows: { transactions: ['tx-private-2'] } })
    ]);

    return context.run(fetchService =>
        Effect.gen(function* () {
            yield* fetchService.handleWillFetch({ scope: ICloudSyncScope.PRIVATE });
            yield* fetchService.handleFetchedChanges(makeFetchedEvent(ICloudSyncScope.PRIVATE));
            yield* fetchService.handleFetchedChanges(makeFetchedEvent(ICloudSyncScope.SHARED));
            yield* fetchService.handleDidFetch({ scope: ICloudSyncScope.SHARED });

            expect(context.afterApplyCalls).toHaveLength(1);
            expect(context.afterApplyCalls[0].touchedRows).toEqual({ transactions: ['tx-shared'] });

            yield* fetchService.handleFetchedChanges(makeFetchedEvent(ICloudSyncScope.PRIVATE));
            yield* fetchService.handleDidFetch({ scope: ICloudSyncScope.PRIVATE });

            expect(context.afterApplyCalls).toHaveLength(2);
            expect(context.afterApplyCalls[1].touchedRows).toEqual({ transactions: ['tx-private-1', 'tx-private-2'] });

            yield* fetchService.handleFetchedChanges(makeFetchedEvent(ICloudSyncScope.PRIVATE));

            expect(Option.some(context.afterApplyCalls).pipe(Option.map(list => list.length))).toEqual(Option.some(3));
        })
    );
});

it.effect('defers PRIVATE stateSerialization until afterApply completes while persisting SHARED immediately', () => {
    const context = makeTestContext([makeBatchResult({ touchedRows: { transactions: ['tx-1'] } })]);

    return context.run(fetchService =>
        Effect.gen(function* () {
            yield* fetchService.handleStateSerialization({ scope: ICloudSyncScope.PRIVATE, stateSerialization: 'initial-token' });
            expect(context.stateStoreUpdates).toEqual([{ stateSerialization: 'initial-token' }]);

            yield* fetchService.handleWillFetch({ scope: ICloudSyncScope.PRIVATE });
            yield* fetchService.handleFetchedChanges(makeFetchedEvent());
            yield* fetchService.handleStateSerialization({ scope: ICloudSyncScope.PRIVATE, stateSerialization: 'token-1' });
            yield* fetchService.handleStateSerialization({ scope: ICloudSyncScope.PRIVATE, stateSerialization: 'token-2' });
            yield* fetchService.handleStateSerialization({ scope: ICloudSyncScope.SHARED, stateSerialization: 'shared-token' });

            expect(context.stateStoreUpdates).toEqual([
                { stateSerialization: 'initial-token' },
                { sharedStateSerialization: 'shared-token' }
            ]);
            expect(context.callOrder).toEqual(['stateStore.update', 'stateStore.update']);

            yield* fetchService.handleDidFetch({ scope: ICloudSyncScope.PRIVATE });

            expect(context.callOrder).toEqual(['stateStore.update', 'stateStore.update', 'afterApply', 'stateStore.update']);
            expect(context.stateStoreUpdates).toEqual([
                { stateSerialization: 'initial-token' },
                { sharedStateSerialization: 'shared-token' },
                { stateSerialization: 'token-2' }
            ]);
        })
    );
});

it.effect('persists deferred PRIVATE stateSerialization after flushing ownerTransferRetries and clears retries', () => {
    const context = makeTestContext([makeBatchResult({ ownerTransferRetries: [{ linkId: 'link-1', zone: PERSONAL_SYNC_ZONE }] })]);

    return context.run(fetchService =>
        Effect.gen(function* () {
            yield* fetchService.handleWillFetch({ scope: ICloudSyncScope.PRIVATE });
            yield* fetchService.handleStateSerialization({ scope: ICloudSyncScope.PRIVATE, stateSerialization: 'deferred-token' });
            yield* fetchService.handleFetchedChanges(makeFetchedEvent());

            expect(context.ownerTransferCalls).toEqual([]);
            expect(context.stateStoreUpdates).toEqual([]);

            yield* fetchService.handleDidFetch({ scope: ICloudSyncScope.PRIVATE });

            expect(context.ownerTransferCalls).toEqual([[{ linkId: 'link-1', zone: PERSONAL_SYNC_ZONE }]]);
            expect(context.callOrder).toEqual(['afterApply', 'enqueueOwnerTransfers', 'stateStore.update']);
            expect(context.stateStoreUpdates).toEqual([{ stateSerialization: 'deferred-token' }]);

            yield* fetchService.handleStateSerialization({ scope: ICloudSyncScope.PRIVATE, stateSerialization: 'next-token' });

            expect(context.stateStoreUpdates).toEqual([{ stateSerialization: 'deferred-token' }, { stateSerialization: 'next-token' }]);
        })
    );
});

it.effect('flushes and clears ownerTransferRetries on SHARED didFetch so subsequent stateSerialization persists', () => {
    const context = makeTestContext([makeBatchResult({ ownerTransferRetries: [{ linkId: 'link-shared', zone: PERSONAL_SYNC_ZONE }] })]);

    return context.run(fetchService =>
        Effect.gen(function* () {
            yield* fetchService.handleFetchedChanges(makeFetchedEvent(ICloudSyncScope.SHARED));
            yield* fetchService.handleStateSerialization({ scope: ICloudSyncScope.SHARED, stateSerialization: 'blocked-token' });

            expect(context.ownerTransferCalls).toEqual([]);
            expect(context.stateStoreUpdates).toEqual([]);

            yield* fetchService.handleDidFetch({ scope: ICloudSyncScope.SHARED });

            expect(context.ownerTransferCalls).toEqual([[{ linkId: 'link-shared', zone: PERSONAL_SYNC_ZONE }]]);

            yield* fetchService.handleStateSerialization({ scope: ICloudSyncScope.SHARED, stateSerialization: 'persisted-token' });

            expect(context.stateStoreUpdates).toEqual([{ sharedStateSerialization: 'persisted-token' }]);
        })
    );
});

it.effect('clears isFetching without persisting stateSerialization or stamping completion when a PRIVATE batch failed', () => {
    const context = makeTestContext([makeBatchResult({ touchedRows: { transactions: ['tx-1'] } })], 1);

    return context.run(fetchService =>
        Effect.gen(function* () {
            yield* fetchService.handleWillFetch({ scope: ICloudSyncScope.PRIVATE });
            yield* fetchService.handleFetchedChanges(makeFetchedEvent());
            yield* fetchService.handleStateSerialization({ scope: ICloudSyncScope.PRIVATE, stateSerialization: 'deferred-token' });

            const exit = yield* Effect.exit(fetchService.handleFetchedChanges(makeFetchedEvent()));

            expect(Exit.isFailure(exit)).toBe(true);
            expect(context.publishedStatuses.at(-1)?.status).toBe(CloudSyncStatusEnum.SYNCING);

            yield* fetchService.handleDidFetch({ scope: ICloudSyncScope.PRIVATE });

            expect(context.awaitedZones).toEqual([]);
            expect(context.stateStoreUpdates).toEqual([]);
            expect(context.publishedStatuses.at(-1)).toMatchObject({
                status: CloudSyncStatusEnum.IDLE,
                lastSyncedAt: null,
                isInitialFetchComplete: false
            });
        })
    );
});

it.effect('applies awaited records only after the last batch, for the zones of the finished scope', () => {
    const context = makeTestContext([]);

    return context.run(fetchService =>
        Effect.gen(function* () {
            yield* fetchService.handleWillFetch({ scope: ICloudSyncScope.PRIVATE });
            yield* Effect.replicateEffect(fetchService.handleFetchedChanges(makeFetchedEvent()), 2);

            expect(context.applyModes).toEqual([true, true]);
            expect(context.awaitedZones).toEqual([]);

            yield* fetchService.handleDidFetch({ scope: ICloudSyncScope.SHARED });
            yield* fetchService.handleDidFetch({ scope: ICloudSyncScope.PRIVATE });

            expect(context.awaitedZones).toEqual([[], [PERSONAL_SYNC_ZONE, HOUSEHOLD_SYNC_ZONE]]);
        })
    );
});

it.effect('keeps nothing of a fetch whose engine stopped', () => {
    const context = makeTestContext([makeBatchResult({ touchedRows: { transactions: ['tx-stopped'] } })]);

    return context.run(fetchService =>
        Effect.gen(function* () {
            const state = yield* CloudSyncSessionState;

            yield* fetchService.handleWillFetch({ scope: ICloudSyncScope.PRIVATE });
            yield* fetchService.handleFetchedChanges(makeFetchedEvent());
            yield* fetchService.handleStateSerialization({ scope: ICloudSyncScope.PRIVATE, stateSerialization: 'stopped-token' });
            yield* state.clearTracking;
            yield* fetchService.handleDidFetch({ scope: ICloudSyncScope.PRIVATE });

            expect(context.afterApplyCalls).toEqual([]);
            expect(context.stateStoreUpdates).toEqual([]);

            yield* fetchService.handleStateSerialization({ scope: ICloudSyncScope.PRIVATE, stateSerialization: 'next-token' });
            expect(context.stateStoreUpdates).toEqual([{ stateSerialization: 'next-token' }]);
        })
    );
});
