import { vi } from 'bun:test';

import { appAtomRegistry } from '@app/@generic/constant/app-atom-registry.constant';
import { cloudSyncStatusAtom } from '@app/cloud-sync/constant/cloud-sync-status-atom.constant';
import { householdReadyAtom } from '@app/household/constant/household-ready-atom.constant';
import {
    CloudSyncErrorReasonEnum,
    CloudSyncHost,
    CloudSyncStageEnum,
    CloudSyncStatusEnum,
    CloudSyncTransport,
    CloudSyncTransportError,
    HouseholdShareService,
    ICloudErrorCode,
    ICloudSyncScope,
    SyncApplyService
} from '@budgie/cloud-sync';
import {
    PERSONAL_SYNC_ZONE,
    HOUSEHOLD_SYNC_ZONE,
    SyncDatabaseScopeEnum,
    SyncIdentityRepository,
    SyncZoneRegistryRepository,
    SyncZoneRoleEnum
} from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as TestClock from 'effect/testing/TestClock';

import { isDefined } from '@rnw-community/shared';

import {
    seed,
    testDb,
    failedSaveOf,
    fetchedEvent,
    flattenBatches,
    readOutboxCount,
    reconfigureAndAcknowledgeMeta,
    runSyncService,
    savedFrom,
    sentEvent,
    syncAccount
} from '../../harness';

const readSystemFields = (recordName: string) =>
    testDb.$client
        .unsafe<{ readonly systemFields: string | null }>('SELECT system_fields AS systemFields FROM sync_record WHERE sync_id = ?', [
            recordName
        ])
        .pipe(Effect.map(rows => rows.at(0)?.systemFields ?? null));

const registerOwnedHousehold = Effect.flatMap(SyncZoneRegistryRepository, registry =>
    registry.upsert({
        zoneLabel: HOUSEHOLD_SYNC_ZONE,
        zoneName: 'Household',
        ownerName: '__defaultOwner__',
        databaseScope: SyncDatabaseScopeEnum.PRIVATE,
        role: SyncZoneRoleEnum.OWNER
    })
);

const enqueueAccounts = Effect.fnUntraced(function* (...[context, service]: Parameters<typeof reconfigureAndAcknowledgeMeta>) {
    yield* reconfigureAndAcknowledgeMeta(context, service);
    yield* seed.account({ title: 'First' });
    yield* seed.account({ title: 'Second' });
    yield* service.drain;

    return flattenBatches(context.transport.calls.savedBatches).filter(record => record.recordType === 'Account');
});

describe('cloud-sync/sync-service drain', () => {
    it.effect('pushes a due heartbeat while every data zone is paused', () =>
        runSyncService((context, service) =>
            Effect.gen(function* () {
                yield* TestClock.setTime(Date.now());
                yield* reconfigureAndAcknowledgeMeta(context, service);
                const heartbeats = flattenBatches(context.transport.calls.savedBatches).filter(
                    record => record.recordType === 'SyncDevice'
                );
                yield* service.handleSentChanges(sentEvent({ savedRecords: savedFrom(heartbeats, 'heartbeat') }));
                yield* testDb.$client.unsafe(
                    'INSERT INTO sync_pending(sync_zone, sync_id, record_type, missing_record_type, missing_sync_id, payload) VALUES (?, ?, ?, ?, ?, ?)',
                    [PERSONAL_SYNC_ZONE, 'future', 'Account', 'SchemaVersion', '', '{"schemaVersion":999}']
                );
                yield* TestClock.adjust('1 day');
                yield* service.drain;
                expect(
                    flattenBatches(context.transport.calls.savedBatches).filter(record => record.recordType === 'SyncDevice')
                ).toHaveLength(2);
            })
        )
    );
    it.effect.each([ICloudSyncScope.PRIVATE, ICloudSyncScope.SHARED])('discards invalid %s engine state and retries once', scope =>
        runSyncService((context, service) =>
            Effect.gen(function* () {
                if (scope === ICloudSyncScope.SHARED) {
                    yield* (yield* SyncZoneRegistryRepository).upsert({
                        zoneLabel: HOUSEHOLD_SYNC_ZONE,
                        zoneName: 'Household',
                        ownerName: 'owner-b',
                        databaseScope: SyncDatabaseScopeEnum.SHARED,
                        role: SyncZoneRoleEnum.PARTICIPANT
                    });
                }
                yield* reconfigureAndAcknowledgeMeta(context, service);
                const stateKey = scope === ICloudSyncScope.PRIVATE ? 'stateSerialization' : 'sharedStateSerialization';
                context.store.holder.state = { ...context.store.holder.state, [stateKey]: 'corrupt' };
                context.transport.behavior.isStateInvalid = true;
                yield* service.stopEngine;
                yield* service.reconfigure;
                const started = scope === ICloudSyncScope.PRIVATE ? context.transport.calls.started : context.transport.calls.sharedStarted;
                if (scope === ICloudSyncScope.PRIVATE) {
                    expect(appAtomRegistry.get(cloudSyncStatusAtom).isInitialFetchComplete).toBe(false);
                }
                expect(started.slice(-2)).toEqual(['corrupt', null]);
                expect(context.store.holder.state[stateKey]).toBeNull();
                expect(appAtomRegistry.get(cloudSyncStatusAtom).status).not.toBe(CloudSyncStatusEnum.ERROR);
            })
        )
    );
    it.effect.each([ICloudErrorCode.QUOTA_EXCEEDED, ICloudErrorCode.ACCOUNT_UNAVAILABLE])(
        'restarts after terminal initial meta failure %s',
        code =>
            runSyncService((context, service) =>
                Effect.gen(function* () {
                    yield* registerOwnedHousehold;
                    const publishHousehold = vi.spyOn(yield* CloudSyncHost, 'publishHousehold');
                    const account = yield* seed.account({ title: 'Waiting for meta' });
                    yield* service.reconfigure;
                    const [meta] = context.transport.calls.savedBatches;
                    expect(publishHousehold).toHaveBeenLastCalledWith(true);
                    expect(appAtomRegistry.get(householdReadyAtom)).toBe(true);
                    publishHousehold.mockClear();
                    const publishStatus = vi.spyOn(yield* CloudSyncHost, 'publishStatus');
                    expect.soft(appAtomRegistry.get(cloudSyncStatusAtom).status).toBe(CloudSyncStatusEnum.SYNCING);
                    yield* service.handleSentChanges(
                        sentEvent({
                            failedSaves: meta.map(record => ({
                                ...failedSaveOf(record, code, 'terminal', null),
                                isRetried: false
                            }))
                        })
                    );
                    const expectedStatus = code === ICloudErrorCode.QUOTA_EXCEEDED ? CloudSyncStatusEnum.IDLE : CloudSyncStatusEnum.ERROR;
                    expect.soft(new Set(publishStatus.mock.calls.map(([status]) => status.status))).toEqual(new Set([expectedStatus]));
                    expect(
                        publishStatus.mock.calls.every(([status]) => status.isQuotaExceeded === (code === ICloudErrorCode.QUOTA_EXCEEDED))
                    ).toBe(true);
                    expect(new Set(publishHousehold.mock.calls.map(([isReady]) => isReady))).toEqual(new Set([false]));
                    expect(appAtomRegistry.get(householdReadyAtom)).toBe(false);
                    expect(context.transport.calls.stopped).toBeGreaterThan(0);
                    expect(appAtomRegistry.get(cloudSyncStatusAtom).status).not.toBe(CloudSyncStatusEnum.SYNCING);
                    expect(appAtomRegistry.get(cloudSyncStatusAtom).isQuotaExceeded).toBe(code === ICloudErrorCode.QUOTA_EXCEEDED);
                    if (code === ICloudErrorCode.ACCOUNT_UNAVAILABLE) {
                        expect(appAtomRegistry.get(cloudSyncStatusAtom).status).toBe(CloudSyncStatusEnum.ERROR);
                        expect(appAtomRegistry.get(cloudSyncStatusAtom).errorReason).toBe(CloudSyncErrorReasonEnum.ACCOUNT_NEEDS_ATTENTION);
                    }
                    expect(flattenBatches(context.transport.calls.savedBatches).some(record => record.recordName === account.syncId)).toBe(
                        false
                    );
                    yield* service.start();
                    yield* context.foregroundHandled.await;
                    expect(context.transport.calls.started).toHaveLength(2);
                    const retryMeta = flattenBatches(context.transport.calls.savedBatches.slice(1)).filter(
                        record => record.recordType === 'SyncMeta'
                    );
                    expect(retryMeta).toHaveLength(1);
                    expect.soft(appAtomRegistry.get(cloudSyncStatusAtom).status).toBe(CloudSyncStatusEnum.SYNCING);
                    const beforeData = context.transport.calls.savedBatches.length;
                    publishStatus.mockClear();
                    yield* service.handleSentChanges(sentEvent({ savedRecords: savedFrom(retryMeta, 'retry-meta') }));
                    expect(publishStatus.mock.calls.map(([status]) => status.status)).not.toContain(CloudSyncStatusEnum.IDLE);
                    const data = flattenBatches(context.transport.calls.savedBatches.slice(beforeData));
                    expect(data.some(record => record.recordName === account.syncId)).toBe(true);
                    expect(appAtomRegistry.get(cloudSyncStatusAtom).status).toBe(CloudSyncStatusEnum.SYNCING);
                    yield* service.handleSentChanges(sentEvent({ savedRecords: savedFrom(data, 'retry-data') }));
                    expect(appAtomRegistry.get(cloudSyncStatusAtom).status).toBe(CloudSyncStatusEnum.IDLE);
                })
            )
    );
    it.effect.each([ICloudErrorCode.INVALID_ARGUMENTS, ICloudErrorCode.SERVER_REJECTED_REQUEST, ICloudErrorCode.CONSTRAINT_VIOLATION])(
        'does not describe a startup failure as rejected user changes for %s',
        code =>
            runSyncService((_context, service) =>
                Effect.gen(function* () {
                    vi.spyOn(yield* CloudSyncTransport, 'ensureZone').mockReturnValueOnce(
                        Effect.fail(CloudSyncTransportError.make({ code, message: 'private details' }))
                    );
                    yield* service.reconfigure;
                    expect(appAtomRegistry.get(cloudSyncStatusAtom)).toMatchObject({
                        errorReason: CloudSyncErrorReasonEnum.UNKNOWN,
                        diagnostic: { stage: CloudSyncStageEnum.START, code }
                    });
                })
            )
    );
    it.effect.each([
        { code: ICloudErrorCode.NETWORK_UNAVAILABLE, expectedStatus: CloudSyncStatusEnum.ERROR },
        { code: ICloudErrorCode.ACCOUNT_UNAVAILABLE, expectedStatus: CloudSyncStatusEnum.PAUSED_SIGNED_OUT }
    ])('publishes only the blocked status after startup metadata enqueue fails with $code', ({ code, expectedStatus }) =>
        runSyncService((context, service) =>
            Effect.gen(function* () {
                yield* registerOwnedHousehold;
                const publishHousehold = vi.spyOn(yield* CloudSyncHost, 'publishHousehold');
                const publishStatus = vi.spyOn(yield* CloudSyncHost, 'publishStatus');
                vi.spyOn(yield* CloudSyncTransport, 'addPendingSaves').mockImplementationOnce(() => {
                    expect(appAtomRegistry.get(cloudSyncStatusAtom).status).toBe(CloudSyncStatusEnum.SYNCING);
                    expect(publishHousehold).toHaveBeenLastCalledWith(true);
                    expect(appAtomRegistry.get(householdReadyAtom)).toBe(true);
                    publishHousehold.mockClear();
                    publishStatus.mockClear();

                    return Effect.fail(CloudSyncTransportError.make({ code, message: 'enqueue failed' }));
                });
                yield* service.reconfigure;
                expect(context.transport.calls.isRunning).toBe(false);
                expect(appAtomRegistry.get(cloudSyncStatusAtom).status).toBe(expectedStatus);
                expect.soft(publishStatus.mock.calls.map(([status]) => status.status)).toEqual([expectedStatus]);
                expect(publishHousehold.mock.calls).toEqual([[false]]);
                expect(appAtomRegistry.get(householdReadyAtom)).toBe(false);
            })
        )
    );
    it.effect('reports a startup transport failure without its message and clears it on retry', () =>
        runSyncService((context, service) =>
            Effect.gen(function* () {
                context.transport.behavior.isSaveFailing = true;
                yield* service.reconfigure;
                expect(appAtomRegistry.get(cloudSyncStatusAtom).diagnostic).toEqual({
                    stage: CloudSyncStageEnum.START,
                    code: ICloudErrorCode.NETWORK_UNAVAILABLE
                });
                context.transport.behavior.isSaveFailing = false;
                yield* service.retry;
                expect(appAtomRegistry.get(cloudSyncStatusAtom).diagnostic).toBeNull();
                expect(context.transport.calls.savedBatches).toHaveLength(1);
            })
        )
    );
    it.effect('restarts the engine and submits a pending account once after startup enqueue fails', () =>
        runSyncService((context, service) =>
            Effect.gen(function* () {
                yield* reconfigureAndAcknowledgeMeta(context, service);
                yield* service.stopEngine;
                const account = yield* seed.account({ title: 'Pending at startup' });
                context.transport.behavior.isSaveFailing = true;
                yield* service.reconfigure;
                expect.soft(context.transport.calls.isRunning).toBe(false);
                context.transport.behavior.isSaveFailing = false;
                yield* service.retry;
                expect(
                    flattenBatches(context.transport.calls.savedBatches).filter(record => record.recordName === account.syncId)
                ).toHaveLength(1);
            })
        )
    );
    it.effect('keeps a rejected account retryable when the next native enqueue fails', () =>
        runSyncService((context, service) =>
            Effect.gen(function* () {
                yield* reconfigureAndAcknowledgeMeta(context, service);
                yield* seed.account({ title: 'Pending on retry' });
                yield* service.drain;
                const [[account]] = context.transport.calls.savedBatches.slice(-1);
                yield* service.handleSentChanges(
                    sentEvent({ failedSaves: [failedSaveOf(account, ICloudErrorCode.SERVER_REJECTED_REQUEST, 'private details', null)] })
                );
                context.transport.behavior.isSaveFailing = true;
                expect(Exit.isFailure(yield* Effect.exit(service.retry))).toBe(true);
                expect.soft(appAtomRegistry.get(cloudSyncStatusAtom).diagnostic).toEqual({
                    stage: CloudSyncStageEnum.SEND,
                    code: ICloudErrorCode.NETWORK_UNAVAILABLE
                });
                context.transport.behavior.isSaveFailing = false;
                yield* service.retry;
                expect(appAtomRegistry.get(cloudSyncStatusAtom).diagnostic).toBeNull();
                expect(
                    flattenBatches(context.transport.calls.savedBatches).filter(record => record.recordName === account.recordName)
                ).toHaveLength(2);
            })
        )
    );
    it.effect.each([true, false])('requeues only the batch companion of a native retry (companion first: %s)', companionFirst =>
        runSyncService((context, service) =>
            Effect.gen(function* () {
                const [first, second] = yield* enqueueAccounts(context, service);
                const cause = failedSaveOf(first, ICloudErrorCode.SERVICE_BUSY, 'busy', null);
                const companion = failedSaveOf(second, ICloudErrorCode.BATCH_REQUEST_FAILED, 'atomic', null);
                yield* service.handleSentChanges(sentEvent({ failedSaves: companionFirst ? [companion, cause] : [cause, companion] }));
                expect(appAtomRegistry.get(cloudSyncStatusAtom).diagnostic).toBeNull();
                expect(context.transport.calls.savedBatches.at(-1)).toEqual([second]);
                yield* service.handleSentChanges(sentEvent({ savedRecords: savedFrom([first, second], 'ok') }));
                expect(yield* readSystemFields(first.recordName)).toBe('ok');
                expect(yield* readSystemFields(second.recordName)).toBe('ok');
            })
        )
    );
    it.effect('requeues a save when an already deleted record aborted the same batch', () =>
        runSyncService((context, service) =>
            Effect.gen(function* () {
                const deleted = yield* syncAccount(context, service, 'Already deleted');
                yield* testDb.$client.unsafe('DELETE FROM accounts WHERE id = ?', [deleted.id]);
                yield* seed.account({ title: 'Companion' });
                yield* service.drain;
                const [[added]] = context.transport.calls.savedBatches.slice(-1);
                const [target] = context.transport.calls.deletedBatches.flat();
                const before = context.transport.calls.savedBatches.length;
                yield* service.handleSentChanges(
                    sentEvent({
                        failedSaves: [failedSaveOf(added, ICloudErrorCode.BATCH_REQUEST_FAILED, 'atomic', null)],
                        failedDeletes: [{ ...target, code: ICloudErrorCode.UNKNOWN_ITEM, isRetried: false, message: 'deleted' }]
                    })
                );
                expect(context.transport.calls.savedBatches.slice(before)).toEqual([[added]]);
                expect(appAtomRegistry.get(cloudSyncStatusAtom).diagnostic).toBeNull();
                expect(yield* readOutboxCount).toBe(1);
            })
        )
    );
    it.effect.each([
        ICloudErrorCode.BATCH_REQUEST_FAILED,
        ICloudErrorCode.UNKNOWN,
        ICloudErrorCode.SERVER_RECORD_CHANGED,
        ICloudErrorCode.QUOTA_EXCEEDED
    ])('does not repeatedly enqueue batch companions without a recoverable cause for %s', code =>
        runSyncService((context, service) =>
            Effect.gen(function* () {
                const [first, second] = yield* enqueueAccounts(context, service);
                const before = context.transport.calls.savedBatches.length;
                yield* service.handleSentChanges(
                    sentEvent({
                        failedSaves: [
                            failedSaveOf(first, ICloudErrorCode.BATCH_REQUEST_FAILED, 'atomic', null),
                            failedSaveOf(second, code, 'unhandled', null)
                        ]
                    })
                );
                yield* service.drain;
                expect(context.transport.calls.savedBatches).toHaveLength(before);
                expect(appAtomRegistry.get(cloudSyncStatusAtom).isQuotaExceeded).toBe(code === ICloudErrorCode.QUOTA_EXCEEDED);
            })
        )
    );
    it.live('does not requeue a Personal batch companion for a retried Household save', () =>
        runSyncService((context, service) =>
            Effect.gen(function* () {
                yield* registerOwnedHousehold;
                const household = yield* seed.account({ title: 'Joint' });
                yield* (yield* HouseholdShareService).shareAccount(household.id);
                const personal = yield* seed.account({ title: 'Personal' });
                yield* reconfigureAndAcknowledgeMeta(context, service);
                const records = flattenBatches(context.transport.calls.savedBatches);
                const [cause] = records.filter(record => record.zoneName === 'Household' && record.recordName === household.syncId);
                const [companion] = records.filter(record => record.zoneName === 'Personal' && record.recordName === personal.syncId);
                const before = context.transport.calls.savedBatches.length;
                yield* service.handleSentChanges(
                    sentEvent({
                        failedSaves: [
                            failedSaveOf(companion, ICloudErrorCode.BATCH_REQUEST_FAILED, 'atomic', null),
                            failedSaveOf(cause, ICloudErrorCode.SERVICE_BUSY, 'busy', null)
                        ]
                    })
                );
                yield* service.drain;
                expect(context.transport.calls.savedBatches).toHaveLength(before);
            })
        )
    );
    it.effect.each([ICloudErrorCode.UNKNOWN, ICloudErrorCode.BATCH_REQUEST_FAILED, null])(
        'keeps the specific upload failure over %s',
        companionCode =>
            runSyncService((context, service) =>
                Effect.gen(function* () {
                    const [first, second] = yield* enqueueAccounts(context, service);
                    const cause = failedSaveOf(first, ICloudErrorCode.SERVER_REJECTED_REQUEST, 'private details', null);
                    const companion = failedSaveOf(second, companionCode ?? ICloudErrorCode.UNKNOWN, 'batch companion', null);
                    if (!isDefined(companionCode)) {
                        Reflect.set(companion, 'code', 'untrusted native value');
                    }
                    const before = context.transport.calls.savedBatches.length;
                    yield* service.handleSentChanges(
                        sentEvent({
                            failedSaves: companionCode === ICloudErrorCode.BATCH_REQUEST_FAILED ? [companion, cause] : [cause, companion]
                        })
                    );
                    expect(context.transport.calls.savedBatches).toHaveLength(before);
                    const failed = appAtomRegistry.get(cloudSyncStatusAtom);
                    expect(failed.errorReason).toBe(CloudSyncErrorReasonEnum.CHANGES_REJECTED);
                    expect(failed.diagnostic).toEqual({ stage: CloudSyncStageEnum.SEND, code: ICloudErrorCode.SERVER_REJECTED_REQUEST });
                    yield* service.retry;
                    expect(appAtomRegistry.get(cloudSyncStatusAtom).diagnostic).toBeNull();
                    expect(
                        context.transport.calls.savedBatches.slice(before).map(batch => batch.map(record => record.recordName).sort())
                    ).toEqual([[first.recordName, second.recordName].sort()]);
                })
            )
    );
    it.effect('requeues recoverable batch companions after retry releases a previous quota block', () =>
        runSyncService((context, service) =>
            Effect.gen(function* () {
                const [first, second] = yield* enqueueAccounts(context, service);
                yield* service.handleSentChanges(
                    sentEvent({
                        failedSaves: [
                            failedSaveOf(first, ICloudErrorCode.QUOTA_EXCEEDED, 'full', null),
                            failedSaveOf(second, ICloudErrorCode.BATCH_REQUEST_FAILED, 'atomic', null)
                        ]
                    })
                );
                expect(appAtomRegistry.get(cloudSyncStatusAtom).isQuotaExceeded).toBe(true);
                yield* service.retry;
                yield* service.handleSentChanges(
                    sentEvent({
                        failedSaves: [
                            failedSaveOf(first, ICloudErrorCode.NETWORK_UNAVAILABLE, 'offline', null),
                            failedSaveOf(second, ICloudErrorCode.BATCH_REQUEST_FAILED, 'atomic', null)
                        ]
                    })
                );
                expect(context.transport.calls.savedBatches.at(-1)).toEqual([second]);
                expect(appAtomRegistry.get(cloudSyncStatusAtom).diagnostic).toBeNull();
            })
        )
    );
    it.effect('surfaces a new failure when a successful sibling clears a previous quota error', () =>
        runSyncService((context, service) =>
            Effect.gen(function* () {
                yield* reconfigureAndAcknowledgeMeta(context, service);
                yield* seed.account({ title: 'Retry' });
                yield* service.drain;
                const [[account]] = context.transport.calls.savedBatches.slice(-1);
                yield* service.handleSentChanges(
                    sentEvent({ failedSaves: [failedSaveOf(account, ICloudErrorCode.QUOTA_EXCEEDED, 'full', null)] })
                );
                expect(appAtomRegistry.get(cloudSyncStatusAtom).isQuotaExceeded).toBe(true);
                yield* seed.account({ title: 'Other' });
                yield* service.retry;
                const [[saved, failed]] = context.transport.calls.savedBatches.slice(-1);
                yield* service.handleSentChanges(
                    sentEvent({
                        savedRecords: savedFrom([saved], 'saved'),
                        failedSaves: [failedSaveOf(failed, ICloudErrorCode.UNKNOWN, 'unavailable', null)]
                    })
                );
                expect(appAtomRegistry.get(cloudSyncStatusAtom)).toMatchObject({
                    isQuotaExceeded: false,
                    status: CloudSyncStatusEnum.ERROR,
                    diagnostic: { stage: CloudSyncStageEnum.SEND, code: ICloudErrorCode.UNKNOWN }
                });
            })
        )
    );
    it.effect('does not expose unrecognized native codes or messages in the diagnostic', () =>
        runSyncService((context, service) =>
            Effect.gen(function* () {
                yield* service.reconfigure;
                const [[meta]] = context.transport.calls.savedBatches;
                const failure = failedSaveOf(meta, ICloudErrorCode.UNKNOWN, 'private message', null);

                Reflect.set(failure, 'code', 'untrusted native value');
                yield* service.handleSentChanges(sentEvent({ failedSaves: [failure] }));
                expect(appAtomRegistry.get(cloudSyncStatusAtom).diagnostic).toEqual({
                    stage: CloudSyncStageEnum.SEND,
                    code: ICloudErrorCode.UNKNOWN
                });
            })
        )
    );
    it.effect('keeps the meta envelope across an engine retry', () =>
        runSyncService((context, service) =>
            Effect.gen(function* () {
                yield* seed.account({ title: 'Awaiting meta' });
                yield* service.reconfigure;
                const [meta] = context.transport.calls.savedBatches;
                yield* service.handleSentChanges(
                    sentEvent({
                        failedSaves: meta.map(record => ({
                            ...failedSaveOf(record, ICloudErrorCode.SERVICE_BUSY, 'busy', null),
                            isRetried: true
                        }))
                    })
                );
                yield* service.handleSentChanges(sentEvent({ savedRecords: savedFrom(meta, 'meta-retry') }));
                expect(context.store.holder.state.resolvedLineageId).toBe(yield* (yield* SyncIdentityRepository).ensureLineageId());
                expect(flattenBatches(context.transport.calls.savedBatches).some(record => record.recordType === 'Account')).toBe(true);
            })
        )
    );
    it.effect('sends personal data past 250 blocked household rows', () =>
        runSyncService((context, service) =>
            Effect.gen(function* () {
                yield* testDb.$client.unsafe(
                    "WITH RECURSIVE rows(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM rows WHERE n < 250) INSERT INTO sync_outbox(record_type, sync_zone, sync_id, operation, changed_columns) SELECT 'Account', ?, 'blocked-' || n, 'SAVE', '[]' FROM rows",
                    [HOUSEHOLD_SYNC_ZONE]
                );
                const account = yield* seed.account({ title: 'Sendable' });
                yield* reconfigureAndAcknowledgeMeta(context, service);
                expect(flattenBatches(context.transport.calls.savedBatches).some(record => record.recordName === account.syncId)).toBe(
                    true
                );
            })
        )
    );
    it.effect('resends a non-retried account failure on foreground', () =>
        runSyncService((context, service) =>
            Effect.gen(function* () {
                yield* reconfigureAndAcknowledgeMeta(context, service);
                yield* seed.account({ title: 'Account unavailable' });
                yield* service.drain;
                const records = flattenBatches(context.transport.calls.savedBatches).filter(record => record.recordType === 'Account');
                yield* service.handleSentChanges(
                    sentEvent({
                        failedSaves: records.map(record => ({
                            ...failedSaveOf(record, ICloudErrorCode.ACCOUNT_UNAVAILABLE, 'restricted', null),
                            isRetried: false
                        }))
                    })
                );
                expect(appAtomRegistry.get(cloudSyncStatusAtom).status).not.toBe(CloudSyncStatusEnum.SYNCING);
                const batches = context.transport.calls.savedBatches.length;
                yield* service.start();
                yield* context.foregroundHandled.await;
                expect(context.transport.calls.savedBatches.length).toBeGreaterThan(batches);
            })
        )
    );
    it.effect('surfaces oversized records as an error without repeatedly encoding them', () =>
        runSyncService((context, service) =>
            Effect.gen(function* () {
                yield* reconfigureAndAcknowledgeMeta(context, service);
                const pendingBefore = yield* readOutboxCount;

                yield* seed.account({ title: 'Oversized'.repeat(200_000) });
                yield* service.drain;
                expect(appAtomRegistry.get(cloudSyncStatusAtom).status).toBe(CloudSyncStatusEnum.ERROR);
                expect(appAtomRegistry.get(cloudSyncStatusAtom).errorReason).toBe(CloudSyncErrorReasonEnum.CHANGES_REJECTED);
                const batches = context.transport.calls.savedBatches.length;
                yield* service.drain;
                expect(context.transport.calls.savedBatches).toHaveLength(batches);
                expect(yield* readOutboxCount).toBe(pendingBefore + 1);
            })
        )
    );

    it.effect('acknowledges accepted saves once when an independent delete fails to enqueue', () =>
        runSyncService((context, service) =>
            Effect.gen(function* () {
                const deleted = yield* syncAccount(context, service, 'Deleted');
                yield* testDb.$client.unsafe('DELETE FROM accounts WHERE id = ?', [deleted.id]);
                const added = yield* seed.account({ title: 'Added' });
                context.transport.behavior.isDeleteFailing = true;
                expect(Exit.isFailure(yield* Effect.exit(service.drain))).toBe(true);
                const [accepted] = context.transport.calls.savedBatches.slice(-1);
                expect(accepted.map(record => record.recordName)).toEqual([added.syncId]);
                context.transport.behavior.isDeleteFailing = false;
                yield* service.handleSentChanges(sentEvent({ savedRecords: savedFrom(accepted, 'accepted') }));
                yield* service.retry;
                expect.soft(yield* readSystemFields(accepted[0].recordName)).toBe('accepted');
                expect
                    .soft(flattenBatches(context.transport.calls.savedBatches).filter(record => record.recordName === added.syncId))
                    .toHaveLength(1);
                const targets = context.transport.calls.deletedBatches.flat();
                expect(targets.map(target => target.recordName)).toEqual([deleted.syncId]);
                yield* service.handleSentChanges(sentEvent({ deletedRecords: targets }));
                expect(yield* readOutboxCount).toBe(0);
            })
        )
    );

    it.effect('releases terminal failed deletes and retries them on foreground', () =>
        runSyncService((context, service) =>
            Effect.gen(function* () {
                const account = yield* syncAccount(context, service, 'Deleted cash');
                yield* testDb.$client.unsafe('DELETE FROM accounts WHERE id = ?', [account.id]);
                yield* service.drain;
                const targets = context.transport.calls.deletedBatches.flat();
                expect(targets).toHaveLength(1);
                yield* service.handleSentChanges(
                    sentEvent({
                        failedDeletes: targets.map(target => ({
                            ...target,
                            code: ICloudErrorCode.PERMISSION_FAILURE,
                            isRetried: false,
                            message: 'denied'
                        }))
                    })
                );
                expect(appAtomRegistry.get(cloudSyncStatusAtom).status).toBe(CloudSyncStatusEnum.ERROR);
                const deletesBefore = context.transport.calls.deletedBatches.length;
                yield* service.start();
                yield* context.foregroundHandled.await;
                expect(context.transport.calls.deletedBatches.length).toBeGreaterThan(deletesBefore);
                yield* service.handleSentChanges(sentEvent({ deletedRecords: targets }));
                expect(appAtomRegistry.get(cloudSyncStatusAtom).status).toBe(CloudSyncStatusEnum.IDLE);
            })
        )
    );

    it.effect('lets a fetched deletion win over a save of a record deleted elsewhere', () =>
        runSyncService((context, service) =>
            Effect.gen(function* () {
                const account = yield* syncAccount(context, service, 'Deleted elsewhere');
                yield* testDb.$client.unsafe('UPDATE accounts SET title = ? WHERE id = ?', ['Edited locally', account.id]);
                yield* service.drain;
                const edited = flattenBatches(context.transport.calls.savedBatches).filter(
                    record => record.recordName === account.syncId && record.systemFields === 'saved'
                );
                expect(edited).toHaveLength(1);
                yield* seed.account({ title: 'Unrelated' });
                yield* service.drain;
                const [[companion]] = context.transport.calls.savedBatches.slice(-1);
                const before = context.transport.calls.savedBatches.length;
                yield* service.handleSentChanges(
                    sentEvent({
                        failedSaves: [
                            failedSaveOf(edited[0], ICloudErrorCode.UNKNOWN_ITEM, 'deleted', null),
                            failedSaveOf(companion, ICloudErrorCode.BATCH_REQUEST_FAILED, 'atomic', null)
                        ]
                    })
                );
                expect(context.transport.calls.savedBatches.slice(before)).toEqual([[companion]]);
                yield* service.handleSentChanges(sentEvent({ savedRecords: savedFrom([companion], 'ok') }));
                expect(appAtomRegistry.get(cloudSyncStatusAtom).status).toBe(CloudSyncStatusEnum.IDLE);
                const other = yield* seed.account({ title: 'Still syncing' });
                yield* service.drain;
                const resent = flattenBatches(context.transport.calls.savedBatches).filter(record => record.recordName === account.syncId);
                expect(resent).toHaveLength(2);
                expect(flattenBatches(context.transport.calls.savedBatches).some(record => record.recordName === other.syncId)).toBe(true);
                yield* service.handleFetchedChanges({
                    ...fetchedEvent(),
                    deletions: edited.map(({ zoneName, ownerName, recordName, recordType }) => ({
                        zoneName,
                        ownerName,
                        recordName,
                        recordType
                    }))
                });
                const remaining = yield* testDb.$client.unsafe('SELECT id FROM accounts WHERE id = ?', [account.id]);
                expect(remaining).toHaveLength(0);
                expect(appAtomRegistry.get(cloudSyncStatusAtom).status).not.toBe(CloudSyncStatusEnum.ERROR);
            })
        )
    );

    it.effect('acknowledges successful engine retries after throttling', () =>
        runSyncService((context, service) =>
            Effect.gen(function* () {
                yield* reconfigureAndAcknowledgeMeta(context, service);
                yield* seed.account({ title: 'Retry cash' });
                yield* service.drain;
                const uploaded = flattenBatches(context.transport.calls.savedBatches).filter(record => record.recordType === 'Account');
                expect(uploaded).toHaveLength(1);
                yield* service.handleSentChanges(
                    sentEvent({ failedSaves: uploaded.map(record => failedSaveOf(record, ICloudErrorCode.SERVICE_BUSY, 'busy', null)) })
                );
                expect(appAtomRegistry.get(cloudSyncStatusAtom).status).toBe(CloudSyncStatusEnum.SYNCING);
                yield* service.handleSentChanges(
                    sentEvent({ savedRecords: savedFrom(flattenBatches(context.transport.calls.savedBatches).slice(1), 'retried') })
                );
                expect(yield* readOutboxCount).toBe(0);
                expect(appAtomRegistry.get(cloudSyncStatusAtom).status).toBe(CloudSyncStatusEnum.IDLE);
            })
        )
    );

    it.effect('holds data uploads until the zone meta record is saved, then drains and acknowledges the outbox', () =>
        runSyncService((context, service) =>
            Effect.gen(function* () {
                const account = yield* seed.account({ title: 'Cash' });

                yield* seed.manualExpense({
                    accountId: account.id,
                    amount: 5_000_000,
                    operatedAt: new Date('2026-10-02T10:00:00Z'),
                    title: 'Cafe'
                });
                yield* service.reconfigure;

                expect(context.transport.calls.ensuredZones).toEqual(['Personal']);
                expect(context.transport.calls.started).toEqual([null]);
                expect(flattenBatches(context.transport.calls.savedBatches).map(({ recordType }) => recordType)).toEqual(['SyncMeta']);

                const [meta] = context.transport.calls.savedBatches;

                yield* service.handleSentChanges(sentEvent({ savedRecords: savedFrom(meta, 'system-meta') }));

                const uploaded = flattenBatches(context.transport.calls.savedBatches.slice(1));
                const recordTypes = new Set(uploaded.map(({ recordType }) => recordType));

                expect(recordTypes.has('Account')).toBe(true);
                expect(recordTypes.has('Transaction')).toBe(true);
                expect(appAtomRegistry.get(cloudSyncStatusAtom).status).toBe(CloudSyncStatusEnum.SYNCING);

                yield* service.handleSentChanges(sentEvent({ savedRecords: savedFrom(uploaded, 'system-data') }));

                expect(yield* readOutboxCount).toBe(0);
                expect(yield* readSystemFields(account.syncId ?? '')).toBe('system-data');
                expect(appAtomRegistry.get(cloudSyncStatusAtom).status).toBe(CloudSyncStatusEnum.IDLE);
                expect(context.store.holder.state.resolvedLineageId).toBe(yield* (yield* SyncIdentityRepository).ensureLineageId());
            })
        )
    );

    it.live('moves new data on shared accounts to the household zone before every drain', () =>
        runSyncService((context, service) =>
            Effect.gen(function* () {
                const householdShareService = yield* HouseholdShareService;

                yield* registerOwnedHousehold;
                yield* householdShareService.setShareEverything(true);

                const account = yield* seed.account({ title: 'Joint' });

                yield* seed.manualExpense({
                    accountId: account.id,
                    amount: 5_000_000,
                    operatedAt: new Date('2026-10-02T10:00:00Z'),
                    title: 'Cafe'
                });
                yield* reconfigureAndAcknowledgeMeta(context, service);

                const uploaded = flattenBatches(context.transport.calls.savedBatches.slice(1));
                const [zoneRow] = yield* testDb.$client.unsafe<{ readonly syncZone: string }>(
                    'SELECT sync_zone AS syncZone FROM accounts WHERE id = ?',
                    [account.id]
                );

                expect(zoneRow.syncZone).toBe(HOUSEHOLD_SYNC_ZONE);
                expect(uploaded.some(({ recordName, zoneName }) => recordName === account.syncId && zoneName === 'Household')).toBe(true);
                const [transactionRow] = yield* testDb.$client.unsafe<{ readonly syncId: string }>(
                    'SELECT sync_id AS syncId FROM transactions WHERE sync_zone = ?',
                    [HOUSEHOLD_SYNC_ZONE]
                );

                expect(uploaded.some(({ recordName, zoneName }) => recordName === transactionRow.syncId && zoneName === 'Household')).toBe(
                    true
                );
            })
        )
    );

    it.effect('re-pushes a record with the server system fields after resolving a server record conflict', () =>
        runSyncService((context, service) =>
            Effect.gen(function* () {
                const account = yield* seed.account({ title: 'Cash' });

                yield* testDb.$client.unsafe('UPDATE accounts SET title = ? WHERE id = ?', ['Mine', account.id]);
                yield* reconfigureAndAcknowledgeMeta(context, service);

                const firstPush = flattenBatches(context.transport.calls.savedBatches.slice(1)).find(
                    ({ recordType }) => recordType === 'Account'
                );

                if (firstPush === undefined) {
                    return yield* Effect.die('account was not pushed');
                }

                yield* seed.account({ title: 'In the same batch' });
                yield* service.drain;
                const [[companion]] = context.transport.calls.savedBatches.slice(-1);
                const batchesBeforeConflict = context.transport.calls.savedBatches.length;
                const serverFields = Object.fromEntries(
                    Object.entries(firstPush.encryptedFields).flatMap(([field, value]) => (value === null ? [] : [[field, value] as const]))
                );

                yield* service.handleSentChanges(
                    sentEvent({
                        failedSaves: [
                            failedSaveOf(companion, ICloudErrorCode.BATCH_REQUEST_FAILED, 'atomic', null),
                            {
                                ...failedSaveOf(firstPush, ICloudErrorCode.SERVER_RECORD_CHANGED, 'changed', null),
                                serverRecord: {
                                    zoneName: firstPush.zoneName,
                                    ownerName: firstPush.ownerName,
                                    recordName: firstPush.recordName,
                                    recordType: firstPush.recordType,
                                    systemFields: 'system-server',
                                    schemaVersion: firstPush.schemaVersion,
                                    encryptedFields: { ...serverFields, title: 'Theirs', order: 7 }
                                }
                            }
                        ]
                    })
                );

                const retried = flattenBatches(context.transport.calls.savedBatches.slice(batchesBeforeConflict));
                const rePush = retried.find(record => record.recordName === firstPush.recordName);
                expect(retried).toContainEqual(companion);
                expect(appAtomRegistry.get(cloudSyncStatusAtom).diagnostic).toBeNull();

                expect(rePush?.systemFields).toBe('system-server');
                expect(rePush?.recordName).toBe(firstPush.recordName);
            })
        )
    );

    it.effect('sends an explicit null for a cleared field once the record has system fields', () =>
        runSyncService((context, service) =>
            Effect.gen(function* () {
                const account = yield* seed.account({ title: 'Cash' });

                yield* testDb.$client.unsafe('UPDATE accounts SET iban = ? WHERE id = ?', ['DE00', account.id]);
                yield* reconfigureAndAcknowledgeMeta(context, service);

                const firstPush = flattenBatches(context.transport.calls.savedBatches.slice(1)).filter(
                    ({ recordType }) => recordType === 'Account'
                );

                expect(firstPush[0].encryptedFields['iban']).toBe('DE00');
                expect('iban' in firstPush[0].encryptedFields && firstPush[0].encryptedFields['iban'] === null).toBe(false);

                yield* service.handleSentChanges(sentEvent({ savedRecords: savedFrom(firstPush, 'system-1') }));
                yield* testDb.$client.unsafe('UPDATE accounts SET iban = NULL WHERE id = ?', [account.id]);
                yield* service.drain;

                const secondPush = flattenBatches(context.transport.calls.savedBatches).filter(
                    ({ recordType, systemFields }) => recordType === 'Account' && systemFields === 'system-1'
                );

                expect(secondPush).toHaveLength(1);
                expect(secondPush[0].encryptedFields['iban']).toBeNull();
            })
        )
    );

    it.effect('persists engine state after a fetched batch', () =>
        runSyncService((context, service) =>
            Effect.gen(function* () {
                yield* seed.account({ title: 'Cash' });
                yield* service.reconfigure;

                const pushed = flattenBatches(context.transport.calls.savedBatches).find(({ recordType }) => recordType === 'SyncMeta');

                expect(pushed).toBeDefined();

                yield* service.handleFetchedChanges({
                    scope: ICloudSyncScope.PRIVATE,
                    records: [
                        {
                            zoneName: 'Personal',
                            ownerName: '__defaultOwner__',
                            recordName: '0194a000-0000-7000-8000-000000000001',
                            recordType: 'Account',
                            systemFields: 'system-cloud',
                            schemaVersion: 1,
                            encryptedFields: {
                                title: 'From cloud',
                                type: 'CASH',
                                nature: 'ASSET',
                                instrumentCode: 'USD',
                                createdAt: 1_760_000_000_000,
                                updatedAt: 1_760_000_000_000,
                                order: 1
                            }
                        }
                    ],
                    deletions: [],
                    changedShares: []
                });

                yield* service.handleStateSerialization({ scope: ICloudSyncScope.PRIVATE, stateSerialization: 'state-1' });

                expect(context.store.holder.state.stateSerialization).toBe('state-1');
            })
        )
    );

    it.effect('does not persist engine state after a batch handler failed', () =>
        runSyncService((context, service) =>
            Effect.gen(function* () {
                yield* reconfigureAndAcknowledgeMeta(context, service);
                yield* seed.account({ title: 'Cash' });
                context.transport.behavior.isSaveFailing = true;

                const exit = yield* Effect.exit(service.handleSentChanges(sentEvent()));

                expect(Exit.isFailure(exit)).toBe(true);

                yield* service.handleStateSerialization({ scope: ICloudSyncScope.PRIVATE, stateSerialization: 'state-after-failure' });

                expect(context.store.holder.state.stateSerialization).toBeNull();
            })
        )
    );

    it.effect('publishes a device heartbeat record for bank ownership once the zone is claimed', () =>
        runSyncService((context, service) =>
            Effect.gen(function* () {
                yield* TestClock.setTime(Date.now());
                yield* reconfigureAndAcknowledgeMeta(context, service);

                const heartbeat = flattenBatches(context.transport.calls.savedBatches).find(
                    ({ recordType }) => recordType === 'SyncDevice'
                );

                expect(heartbeat?.recordName).toBe('install-a');
                expect(heartbeat?.encryptedFields['installId']).toBe('install-a');

                yield* service.handleSentChanges(
                    sentEvent({ savedRecords: savedFrom(heartbeat === undefined ? [] : [heartbeat], 'system-device') })
                );
                yield* service.drain;

                expect(
                    flattenBatches(context.transport.calls.savedBatches).filter(({ recordType }) => recordType === 'SyncDevice')
                ).toHaveLength(1);
            })
        )
    );

    it.effect('restarts the engine on retry after a fetched batch failure so state serialization persists again', () =>
        runSyncService((context, service) =>
            Effect.gen(function* () {
                yield* reconfigureAndAcknowledgeMeta(context, service);
                yield* service.handleStateSerialization({ scope: ICloudSyncScope.PRIVATE, stateSerialization: 'state-before-failure' });
                expect(context.store.holder.state.stateSerialization).toBe('state-before-failure');

                vi.spyOn(yield* SyncApplyService, 'apply').mockReturnValueOnce(Effect.die('apply failed'));

                const exit = yield* Effect.exit(service.handleFetchedChanges(fetchedEvent()));

                expect(Exit.isFailure(exit)).toBe(true);

                yield* service.handleStateSerialization({ scope: ICloudSyncScope.PRIVATE, stateSerialization: 'state-while-failed' });
                expect(context.store.holder.state.stateSerialization).toBe('state-before-failure');

                const startsBefore = context.transport.calls.started.length;
                const stopsBefore = context.transport.calls.stopped;

                yield* service.retry;

                expect(context.transport.calls.stopped).toBe(stopsBefore + 1);
                expect(context.transport.calls.started).toHaveLength(startsBefore + 1);
                expect(context.transport.calls.started.at(-1)).toBe('state-before-failure');

                yield* service.handleStateSerialization({ scope: ICloudSyncScope.PRIVATE, stateSerialization: 'state-after-retry' });
                expect(context.store.holder.state.stateSerialization).toBe('state-after-retry');
            })
        )
    );

    it.effect.each([ICloudErrorCode.BAD_CONTAINER, ICloudErrorCode.INVALID_ARGUMENTS])(
        'publishes ERROR with SYNC stage when syncNow fails with %s',
        code =>
            runSyncService((context, service) =>
                Effect.gen(function* () {
                    yield* reconfigureAndAcknowledgeMeta(context, service);
                    context.transport.behavior.syncNowError = code;
                    yield* service.retry;
                    yield* Effect.yieldNow;
                    yield* Effect.yieldNow;

                    expect(appAtomRegistry.get(cloudSyncStatusAtom)).toMatchObject({
                        status: CloudSyncStatusEnum.ERROR,
                        diagnostic: { stage: CloudSyncStageEnum.SYNC, code }
                    });
                })
            )
    );

    it.effect.each([
        { code: ICloudErrorCode.NETWORK_UNAVAILABLE, expectedStatus: CloudSyncStatusEnum.IDLE },
        { code: ICloudErrorCode.SYNC_NOT_STARTED, expectedStatus: CloudSyncStatusEnum.SYNCING }
    ])('handles syncNow $code without overwriting status into ERROR', ({ code, expectedStatus }) =>
        runSyncService((context, service) =>
            Effect.gen(function* () {
                yield* reconfigureAndAcknowledgeMeta(context, service);
                yield* service.handleSentChanges(
                    sentEvent({ savedRecords: savedFrom(flattenBatches(context.transport.calls.savedBatches.slice(1)), 'initial') })
                );
                expect(appAtomRegistry.get(cloudSyncStatusAtom).status).toBe(CloudSyncStatusEnum.IDLE);

                yield* service.handleWillFetch({ scope: ICloudSyncScope.PRIVATE });
                expect(appAtomRegistry.get(cloudSyncStatusAtom).status).toBe(CloudSyncStatusEnum.SYNCING);

                context.transport.behavior.syncNowError = code;
                yield* service.retry;
                yield* Effect.yieldNow;
                yield* Effect.yieldNow;

                expect(appAtomRegistry.get(cloudSyncStatusAtom)).toMatchObject({
                    status: expectedStatus,
                    diagnostic: null
                });
            })
        )
    );

    it.effect('stops engine on syncNow ACCOUNT_UNAVAILABLE and recovers on retry once account returns', () =>
        runSyncService((context, service) =>
            Effect.gen(function* () {
                yield* reconfigureAndAcknowledgeMeta(context, service);
                const stopsBefore = context.transport.calls.stopped;
                const startsBefore = context.transport.calls.started.length;

                context.transport.behavior.syncNowError = ICloudErrorCode.ACCOUNT_UNAVAILABLE;
                yield* service.retry;
                yield* Effect.yieldNow;
                yield* Effect.yieldNow;

                expect(context.transport.calls.stopped).toBe(stopsBefore + 1);
                expect(appAtomRegistry.get(cloudSyncStatusAtom).status).toBe(CloudSyncStatusEnum.PAUSED_SIGNED_OUT);

                context.transport.behavior.syncNowError = null;
                yield* service.retry;
                yield* Effect.yieldNow;
                yield* Effect.yieldNow;

                expect(context.transport.calls.started).toHaveLength(startsBefore + 1);
                expect(appAtomRegistry.get(cloudSyncStatusAtom).status).not.toBe(CloudSyncStatusEnum.PAUSED_SIGNED_OUT);
            })
        )
    );

    it.effect('preserves private fetching indicator when shared syncNow fails with NETWORK_UNAVAILABLE', () =>
        runSyncService((context, service) =>
            Effect.gen(function* () {
                const zones = yield* SyncZoneRegistryRepository;

                yield* zones.upsert({
                    zoneLabel: HOUSEHOLD_SYNC_ZONE,
                    zoneName: 'Household',
                    ownerName: 'owner-shared',
                    databaseScope: SyncDatabaseScopeEnum.SHARED,
                    role: SyncZoneRoleEnum.PARTICIPANT
                });
                yield* reconfigureAndAcknowledgeMeta(context, service);
                yield* service.handleSentChanges(
                    sentEvent({ savedRecords: savedFrom(flattenBatches(context.transport.calls.savedBatches.slice(1)), 'initial') })
                );

                yield* service.handleWillFetch({ scope: ICloudSyncScope.PRIVATE });
                expect(appAtomRegistry.get(cloudSyncStatusAtom).status).toBe(CloudSyncStatusEnum.SYNCING);

                context.transport.behavior.syncNowError = ICloudErrorCode.NETWORK_UNAVAILABLE;
                context.transport.behavior.syncNowErrorScope = ICloudSyncScope.SHARED;
                yield* service.retry;
                yield* Effect.yieldNow;
                yield* Effect.yieldNow;

                expect(appAtomRegistry.get(cloudSyncStatusAtom).status).toBe(CloudSyncStatusEnum.SYNCING);
            })
        )
    );
});
