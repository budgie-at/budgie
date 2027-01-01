import {
    HOUSEHOLD_SYNC_ZONE,
    PERSONAL_SYNC_ZONE,
    SyncDatabaseScopeEnum,
    SyncZoneRegistryRepository,
    SyncZoneRoleEnum
} from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Ref from 'effect/Ref';
import * as Schema from 'effect/Schema';
import * as Semaphore from 'effect/Semaphore';

import { isDefined } from '@rnw-community/shared';

import { HouseholdEndModeEnum } from '../../household/enum/household-end-mode.enum';
import { ICLOUD_DEFAULT_OWNER_NAME } from '../../transport/constant/icloud-default-owner-name.constant';
import { ICloudErrorCode } from '../../transport/enum/icloud-error-code.enum';
import { ICloudSyncScope } from '../../transport/enum/icloud-sync-scope.enum';
import { CLOUD_SYNC_RECORDS } from '../constant/cloud-sync-records.constant';
import { CloudSyncErrorReasonEnum } from '../enum/cloud-sync-error-reason.enum';
import { CloudSyncEventKindEnum } from '../enum/cloud-sync-event-kind.enum';
import { CloudSyncRestorePhaseEnum } from '../enum/cloud-sync-restore-phase.enum';
import { CloudSyncStageEnum } from '../enum/cloud-sync-stage.enum';
import { CloudSyncStatusEnum } from '../enum/cloud-sync-status.enum';
import { CloudSyncHost } from '../port/cloud-sync-host.port';
import { CloudSyncStateStore } from '../port/cloud-sync-state-store.port';
import { buildCloudSyncKey } from '../utils/build-cloud-sync-key.util';
import { isOwnZoneName } from '../utils/is-own-zone-name.util';

import type { SyncOwnerTransferRetryInterface } from '../../apply/interface/sync-owner-transfer-retry.interface';
import type { SyncPausedZoneInterface } from '../../apply/interface/sync-paused-zone.interface';
import type { SyncStoredCopyInterface } from '../../own/interface/sync-stored-copy.interface';
import type { SyncStoredDocInterface } from '../../own/interface/sync-stored-doc.interface';
import type { ICloudRecordId } from '../../transport/interface/icloud-record-id.interface';
import type { ICloudScopedEvent } from '../../transport/interface/icloud-scoped-event.interface';
import type { CloudSyncDownloadInterface } from '../interface/cloud-sync-download.interface';
import type { CloudSyncEnvelopeInterface } from '../interface/cloud-sync-envelope.interface';
import type { CloudSyncPrivateFetchInterface } from '../interface/cloud-sync-private-fetch.interface';
import type { CloudSyncPushedItemInterface } from '../interface/cloud-sync-pushed-item.interface';
import type { CloudSyncSessionInterface } from '../interface/cloud-sync-session.interface';
import type { CloudSyncEventType } from '../type/cloud-sync-event.type';
import type { SyncZoneRegistryEntityInterface } from '@budgie/contracts';

export class CloudSyncSessionState extends Context.Service<CloudSyncSessionState>()('@budgie/cloud-sync/CloudSyncSessionState', {
    make: Effect.gen(function* () {
        const host = yield* CloudSyncHost;
        const stateStore = yield* CloudSyncStateStore;
        const zoneRegistryRepository = yield* SyncZoneRegistryRepository;
        const lock = yield* Semaphore.make(1);
        const session = yield* Ref.make<CloudSyncSessionInterface>({
            isEngineRunning: false,
            isSharedEngineRunning: false,
            isAwaitingMeta: false,
            isReconciling: false,
            isHouseholdReconciling: false,
            isQuotaExceeded: false,
            isFetching: false,
            blocked: null,
            diagnostic: null,
            errorReason: CloudSyncErrorReasonEnum.UNKNOWN,
            lastSyncedAt: null,
            fetchedRecordCount: 0,
            isInitialFetchComplete: false,
            attemptZoneName: null,
            isSwitchStopped: false
        });
        const attemptLabel = 'switch';
        const ownerTransferRetries = new Map<string, Set<string>>();
        const privateOwnerName = yield* Ref.make<string | null>(null);
        const zones = new Map<string, Pick<SyncZoneRegistryEntityInterface, 'databaseScope' | 'ownerName' | 'role' | 'zoneName'>>();
        const labelByZone = new Map<string, string>();
        const pushed = new Map<string, CloudSyncPushedItemInterface>();
        const itemKeyByRecordKey = new Map<string, string>();
        const sidePending = new Map<string, CloudSyncEnvelopeInterface>();
        const heldKeys = new Set<string>();
        const failedKeys = new Set<string>();
        const quotaKeys = new Set<string>();
        const pausedLabels = new Set<string>();
        const sentDocs = new Map<string, SyncStoredDocInterface>();
        const sentCopies = new Map<string, SyncStoredCopyInterface>();
        const lateKeys = new Set<string>();
        const failedBatches = new Set<ICloudSyncScope>();
        const reads = new Map<ICloudSyncScope, ICloudScopedEvent>();
        const finishedReads = new WeakSet<ICloudScopedEvent>();
        const noFetch: CloudSyncPrivateFetchInterface = { isRunning: false, automation: null, stateSerialization: null };
        const privateFetch = yield* Ref.make(noFetch);
        const download = yield* Ref.make<CloudSyncDownloadInterface | null>(null);

        const engineRuns = new Map<ICloudSyncScope, object>();
        const runByEvent = new WeakMap<ICloudScopedEvent, object>();

        const forgetSent = (label: string, sent: Map<string, unknown>): void => {
            [...sent.keys()].forEach(name => lateKeys.add(buildCloudSyncKey(label, name)));
            sent.clear();
        };

        const isSwitched = (): boolean => isOwnZoneName(zones.get(PERSONAL_SYNC_ZONE)?.zoneName);

        const locked = <A, E, R>(effect: Effect.Effect<A, E, R>) => lock.withPermits(1)(host.withAsyncSql(effect));

        const lockedEvent = <A, E, R>(effect: Effect.Effect<A, E, R>, event: ICloudScopedEvent) =>
            locked(
                Effect.suspend(() => {
                    const run = runByEvent.get(event);

                    return isDefined(run) && run !== engineRuns.get(event.scope) ? Effect.void : effect;
                })
            );

        const registerPrivateZone = (zoneLabel: string, zoneName: string) =>
            zoneRegistryRepository.upsert({
                zoneLabel,
                zoneName,
                ownerName: ICLOUD_DEFAULT_OWNER_NAME,
                databaseScope: SyncDatabaseScopeEnum.PRIVATE,
                role: SyncZoneRoleEnum.OWNER
            });

        const loadZones = Effect.fnUntraced(function* () {
            const rows = yield* zoneRegistryRepository.findAll;
            const attempt = rows.find(({ zoneLabel }) => zoneLabel === attemptLabel);

            zones.clear();
            labelByZone.clear();

            for (const zone of rows.filter(row => row !== attempt)) {
                zones.set(zone.zoneLabel, zone);
                labelByZone.set(buildCloudSyncKey(zone.ownerName, zone.zoneName), zone.zoneLabel);
            }

            yield* Ref.update(session, current => ({ ...current, attemptZoneName: attempt?.zoneName ?? null }));
        });

        const publishOwnerNameForRole = Effect.fnUntraced(function* (role: SyncZoneRoleEnum | undefined) {
            const storedOwnerName = role === SyncZoneRoleEnum.PARTICIPANT ? (yield* stateStore.read).householdOwnerDisplayName : null;

            yield* host.publishHouseholdOwnerName(storedOwnerName);
        });

        const isErrorCode = Schema.is(Schema.Enum(ICloudErrorCode));
        const errorReasonByCode: Partial<Record<ICloudErrorCode, CloudSyncErrorReasonEnum>> = {
            [ICloudErrorCode.NETWORK_UNAVAILABLE]: CloudSyncErrorReasonEnum.NETWORK_UNAVAILABLE,
            [ICloudErrorCode.SERVICE_BUSY]: CloudSyncErrorReasonEnum.ICLOUD_BUSY,
            [ICloudErrorCode.LIMIT_EXCEEDED]: CloudSyncErrorReasonEnum.ICLOUD_BUSY,
            [ICloudErrorCode.ACCOUNT_UNAVAILABLE]: CloudSyncErrorReasonEnum.ACCOUNT_NEEDS_ATTENTION,
            [ICloudErrorCode.BACKUP_KEY_UNAVAILABLE]: CloudSyncErrorReasonEnum.ACCOUNT_NEEDS_ATTENTION,
            [ICloudErrorCode.PERMISSION_FAILURE]: CloudSyncErrorReasonEnum.ACCOUNT_NEEDS_ATTENTION,
            [ICloudErrorCode.PARTICIPANT_NEEDS_VERIFICATION]: CloudSyncErrorReasonEnum.ACCOUNT_NEEDS_ATTENTION,
            [ICloudErrorCode.INVALID_ARGUMENTS]: CloudSyncErrorReasonEnum.CHANGES_REJECTED,
            [ICloudErrorCode.SERVER_REJECTED_REQUEST]: CloudSyncErrorReasonEnum.CHANGES_REJECTED,
            [ICloudErrorCode.CONSTRAINT_VIOLATION]: CloudSyncErrorReasonEnum.CHANGES_REJECTED
        };

        const publish = Effect.flatMap(Ref.get(session), current => {
            const household = zones.get(HOUSEHOLD_SYNC_ZONE);
            const isReady =
                isDefined(household) &&
                (household.databaseScope === SyncDatabaseScopeEnum.SHARED ? current.isSharedEngineRunning : current.isEngineRunning);

            return host
                .publishStatus({
                    status:
                        current.blocked ??
                        (current.isAwaitingMeta || current.isFetching || pushed.size + sentDocs.size + sentCopies.size > 0
                            ? CloudSyncStatusEnum.SYNCING
                            : CloudSyncStatusEnum.IDLE),
                    lastSyncedAt: current.lastSyncedAt,
                    fetchedRecordCount: current.fetchedRecordCount,
                    isInitialFetchComplete: current.isInitialFetchComplete,
                    isQuotaExceeded: current.isQuotaExceeded,
                    diagnostic: current.blocked === CloudSyncStatusEnum.ERROR ? current.diagnostic : null,
                    errorReason: current.blocked === CloudSyncStatusEnum.ERROR ? current.errorReason : null
                })
                .pipe(Effect.andThen(host.publishHousehold(isReady)));
        });

        return {
            isErrorCode,
            privateOwnerName,
            ownerTransferRetries,
            trackOwnerTransferRetries: Effect.fn('CloudSyncSessionState.trackOwnerTransferRetries')(
                (retries: readonly SyncOwnerTransferRetryInterface[]) =>
                    Effect.sync(() => {
                        for (const { linkId, zone } of retries) {
                            const targets = ownerTransferRetries.get(linkId) ?? new Set<string>();
                            targets.add(zone);
                            ownerTransferRetries.set(linkId, targets);
                        }
                    })
            ),
            finishReconciliation: (finished: Partial<Pick<CloudSyncSessionInterface, 'isReconciling' | 'isHouseholdReconciling'>>) =>
                Ref.updateAndGet(session, current => ({ ...current, ...finished })).pipe(
                    Effect.flatMap(({ isReconciling, isHouseholdReconciling }) =>
                        isReconciling || isHouseholdReconciling
                            ? Effect.void
                            : stateStore.update({ restorePhase: CloudSyncRestorePhaseEnum.NONE })
                    )
                ),
            locked,
            lockedEvent,
            lockedBatch: <A, E, R>(effect: Effect.Effect<A, E, R>, event: ICloudScopedEvent) =>
                lockedEvent(
                    Effect.tapCause(effect, () => Effect.sync(() => failedBatches.add(event.scope))),
                    event
                ),
            engineRuns,
            stampEvent: (item: CloudSyncEventType): CloudSyncEventType => {
                if ('scope' in item.event && item.kind !== CloudSyncEventKindEnum.ACCOUNT_CHANGE) {
                    runByEvent.set(item.event, engineRuns.get(item.event.scope) ?? {});
                }

                return item;
            },
            failedBatches,
            session,
            zones,
            pushed,
            itemKeyByRecordKey,
            sidePending,
            heldKeys,
            failedKeys,
            quotaKeys,
            pausedLabels,
            sentDocs,
            sentCopies,
            lateKeys,
            forgetSent,
            startRead: (scope: ICloudSyncScope): ICloudScopedEvent => {
                const start = { scope };

                reads.set(scope, start);

                return start;
            },
            finishRead: (start: ICloudScopedEvent): void => {
                finishedReads.add(start);
            },
            invalidateRead: (scope: ICloudSyncScope): void => {
                reads.delete(scope);
            },
            isReadStarted: (scope: ICloudSyncScope): boolean => reads.has(scope),
            isFetched: (scope: ICloudSyncScope): boolean => {
                const start = reads.get(scope);

                return isDefined(start) && finishedReads.has(start) && !failedBatches.has(scope);
            },
            privateFetch,
            patchPrivateFetch: (partial: Partial<CloudSyncPrivateFetchInterface>) =>
                Ref.update(privateFetch, current => ({ ...current, ...partial })),
            download,
            attemptLabel,
            isSwitched,
            isOwnZoneReady: (): boolean => isSwitched() && zones.get(PERSONAL_SYNC_ZONE)?.zoneName !== CLOUD_SYNC_RECORDS.lostZoneName,
            householdZoneName: (): string => (isSwitched() ? CLOUD_SYNC_RECORDS.familyZoneName : CLOUD_SYNC_RECORDS.householdZoneName),
            registerPrivateZone,
            trackPausedZones: Effect.fnUntraced(function* (pausedZones: readonly SyncPausedZoneInterface[]) {
                pausedZones.forEach(({ syncZone }) => pausedLabels.add(syncZone));
                yield* Ref.update(session, current => {
                    const unblocked = current.blocked === CloudSyncStatusEnum.UPDATE_REQUIRED ? null : current.blocked;

                    return { ...current, blocked: pausedLabels.size > 0 ? CloudSyncStatusEnum.UPDATE_REQUIRED : unblocked };
                });
            }),
            publish,
            scopeOf: (label: string): ICloudSyncScope =>
                zones.get(label)?.databaseScope === SyncDatabaseScopeEnum.SHARED ? ICloudSyncScope.SHARED : ICloudSyncScope.PRIVATE,
            householdEndMode: (): HouseholdEndModeEnum =>
                zones.get(HOUSEHOLD_SYNC_ZONE)?.role === SyncZoneRoleEnum.PARTICIPANT
                    ? HouseholdEndModeEnum.DROP
                    : HouseholdEndModeEnum.KEEP_PERSONAL_COPY,
            labelOf: (id: Pick<ICloudRecordId, 'ownerName' | 'zoneName'>): string | undefined =>
                labelByZone.get(buildCloudSyncKey(id.ownerName, id.zoneName)),
            patch: (partial: Partial<CloudSyncSessionInterface>) =>
                Ref.update(session, current => ({
                    ...current,
                    ...partial,
                    diagnostic: 'blocked' in partial ? (partial.diagnostic ?? null) : current.diagnostic
                })).pipe(Effect.andThen(publish)),
            failurePatch: (
                stage: CloudSyncStageEnum,
                nativeCode: ICloudErrorCode
            ): Pick<CloudSyncSessionInterface, 'blocked' | 'errorReason' | 'diagnostic'> => {
                const code = isErrorCode(nativeCode) ? nativeCode : ICloudErrorCode.UNKNOWN;
                const reason = errorReasonByCode[code] ?? CloudSyncErrorReasonEnum.UNKNOWN;

                return {
                    blocked: CloudSyncStatusEnum.ERROR,
                    diagnostic: { stage, code },
                    errorReason:
                        stage === CloudSyncStageEnum.START && reason === CloudSyncErrorReasonEnum.CHANGES_REJECTED
                            ? CloudSyncErrorReasonEnum.UNKNOWN
                            : reason
                };
            },
            dropItem: (itemKey: string): void => {
                const item = pushed.get(itemKey);

                if (isDefined(item)) {
                    for (const target of [...item.records, ...item.deleteTargets]) {
                        const recordKey = buildCloudSyncKey(target.zone, target.recordName);

                        if (itemKeyByRecordKey.get(recordKey) === itemKey) {
                            itemKeyByRecordKey.delete(recordKey);
                        }
                    }
                }

                failedKeys.delete(itemKey);
                pushed.delete(itemKey);
            },
            clearTracking: Effect.suspend(() => {
                engineRuns.clear();
                ownerTransferRetries.clear();
                pushed.clear();
                itemKeyByRecordKey.clear();
                sidePending.clear();
                heldKeys.clear();
                failedKeys.clear();
                quotaKeys.clear();
                pausedLabels.clear();
                forgetSent(PERSONAL_SYNC_ZONE, sentDocs);
                forgetSent(HOUSEHOLD_SYNC_ZONE, sentCopies);
                failedBatches.clear();
                reads.clear();

                return Effect.andThen(Ref.set(download, null), Ref.set(privateFetch, noFetch));
            }),
            refreshZones: Effect.fnUntraced(function* () {
                yield* loadZones();

                if (!isSwitched()) {
                    yield* registerPrivateZone(PERSONAL_SYNC_ZONE, CLOUD_SYNC_RECORDS.personalZoneName);
                    yield* loadZones();
                }

                yield* publishOwnerNameForRole(zones.get(HOUSEHOLD_SYNC_ZONE)?.role);
                yield* publish;
            }),
            publishStoredOwnerName: Effect.fnUntraced(function* () {
                yield* loadZones();
                yield* publishOwnerNameForRole(zones.get(HOUSEHOLD_SYNC_ZONE)?.role);
            })
        };
    })
}) {
    static readonly layer = Layer.effect(CloudSyncSessionState, CloudSyncSessionState.make).pipe(
        Layer.provide(SyncZoneRegistryRepository.layer)
    );
}
