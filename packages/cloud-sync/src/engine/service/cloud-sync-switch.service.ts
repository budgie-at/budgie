import { Db, PERSONAL_SYNC_ZONE, SyncIdentityRepository, SyncZoneRegistryRepository, generateSyncId } from '@budgie/contracts';
import * as Clock from 'effect/Clock';
import * as Context from 'effect/Context';
import * as Duration from 'effect/Duration';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Layer from 'effect/Layer';
import * as Ref from 'effect/Ref';

import { isDefined, isEmptyArray, isNotEmptyArray, isPositiveNumber } from '@rnw-community/shared';

import { SyncFamilyCopyService } from '../../own/service/sync-family-copy.service';
import { SyncOwnRecordService } from '../../own/service/sync-own-record.service';
import { SyncSwitchService } from '../../own/service/sync-switch.service';
import { ICloudErrorCode } from '../../transport/enum/icloud-error-code.enum';
import { ICloudSyncScope } from '../../transport/enum/icloud-sync-scope.enum';
import { CLOUD_SYNC_RECORDS } from '../constant/cloud-sync-records.constant';
import { CloudSyncRestorePhaseEnum } from '../enum/cloud-sync-restore-phase.enum';
import { CloudSyncStageEnum } from '../enum/cloud-sync-stage.enum';
import { cloudSyncDomainLayer } from '../layer/cloud-sync-domain.layer';
import { CloudSyncSafetyCopy } from '../port/cloud-sync-safety-copy.port';
import { CloudSyncStateStore } from '../port/cloud-sync-state-store.port';
import { CloudSyncTransport } from '../port/cloud-sync-transport.port';

import { CloudSyncDrainService } from './cloud-sync-drain.service';
import { CloudSyncEngineService } from './cloud-sync-engine.service';
import { CloudSyncHouseholdService } from './cloud-sync-household.service';
import { CloudSyncOwnService } from './cloud-sync-own.service';
import { CloudSyncSessionState } from './cloud-sync-session-state.service';

import type { ICloudFetchedRecord } from '../../transport/interface/icloud-fetched-record.interface';
import type { CloudSyncDownloadInterface } from '../interface/cloud-sync-download.interface';
import type { CloudSyncSwitchRecordInterface } from '../interface/cloud-sync-switch-record.interface';

export class CloudSyncSwitchService extends Context.Service<CloudSyncSwitchService>()('@budgie/cloud-sync/CloudSyncSwitchService', {
    make: Effect.gen(function* () {
        const transport = yield* CloudSyncTransport;
        const stateStore = yield* CloudSyncStateStore;
        const safetyCopy = yield* CloudSyncSafetyCopy;
        const identityRepository = yield* SyncIdentityRepository;
        const zoneRegistryRepository = yield* SyncZoneRegistryRepository;
        const switchRows = yield* SyncSwitchService;
        const ownRecordService = yield* SyncOwnRecordService;
        const familyCopyService = yield* SyncFamilyCopyService;
        const state = yield* CloudSyncSessionState;
        const ownService = yield* CloudSyncOwnService;
        const drainService = yield* CloudSyncDrainService;
        const engineService = yield* CloudSyncEngineService;
        const householdService = yield* CloudSyncHouseholdService;
        const scope = ICloudSyncScope.PRIVATE;
        const missingBatchSize = 50;
        const takeoverAfterMilliseconds = Duration.toMillis(Duration.days(7));

        const restart = Effect.fnUntraced(function* () {
            yield* drainService.stopEngineUnlocked();
            yield* engineService.reconfigureUnlocked();
        });

        const moveToZone = Effect.fnUntraced(function* (
            switched: CloudSyncSwitchRecordInterface,
            isAttempt: boolean,
            writeRows: ReturnType<typeof switchRows.addToZone>
        ) {
            yield* householdService.finishHouseholdCleanupUnlocked();

            const before = yield* stateStore.read;

            if (before.isHouseholdCleanupPending) {
                return;
            }

            const moved = yield* Effect.exit(
                Effect.gen(function* () {
                    yield* drainService.stopEngineUnlocked();

                    if (before.isSwitchCopyKept !== true) {
                        yield* safetyCopy.createForSwitch;
                    }

                    yield* stateStore.update({
                        stateSerialization: null,
                        sharedStateSerialization: null,
                        householdOwnerDisplayName: null
                    });
                    yield* Db.transaction(
                        Effect.gen(function* () {
                            yield* familyCopyService.forget();
                            yield* writeRows;
                            yield* state.registerPrivateZone(PERSONAL_SYNC_ZONE, switched.zone);

                            if (isAttempt) {
                                yield* state.registerPrivateZone(state.attemptLabel, switched.zone);
                            }
                        })
                    ).pipe(Effect.onError(() => stateStore.update(before)));
                    yield* stateStore.update({ restorePhase: CloudSyncRestorePhaseEnum.NONE, isSwitchCopyKept: true });
                })
            );

            if (Exit.isSuccess(moved)) {
                yield* engineService.reconfigureUnlocked();
                yield* householdService.discoverHouseholdUnlocked();

                return;
            }

            yield* Effect.logError(moved.cause);
            yield* state.patch({ isSwitchStopped: true });
            yield* engineService.reconfigureUnlocked();
            yield* state.patch(state.failurePatch(CloudSyncStageEnum.SYNC, ICloudErrorCode.UNKNOWN));

            if (isAttempt) {
                yield* ownService.saveSwitch({ ...switched, claimedAt: 0 });
            }
        });

        const claim = Effect.fnUntraced(function* (previous: CloudSyncSwitchRecordInterface | null) {
            if (!(yield* identityRepository.hasUserData())) {
                return;
            }

            const { attemptZoneName } = yield* Ref.get(state.session);
            const zone = attemptZoneName ?? `${CLOUD_SYNC_RECORDS.ownZonePrefix}${generateSyncId()}`;

            yield* state.registerPrivateZone(state.attemptLabel, zone);
            yield* state.refreshZones();
            yield* transport.ensureZone(scope, zone);
            yield* ownService.saveSwitch({
                zone,
                claimedAt: yield* Clock.currentTimeMillis,
                isDone: false,
                lineageId: yield* identityRepository.ensureLineageId(),
                tag: previous?.tag ?? null
            });
        });

        const isEverythingConfirmed = Effect.gen(function* () {
            const uploads = yield* ownRecordService.findUploads(1);

            return state.sentDocs.size === 0 && isEmptyArray(uploads) && !(yield* switchRows.hasUnreadChanges);
        });

        const confirmAttempt = Effect.fnUntraced(function* (
            switched: CloudSyncSwitchRecordInterface | null,
            attemptZoneName: string | null
        ) {
            if (switched?.zone !== attemptZoneName) {
                yield* drainService.stopEngineUnlocked();
                yield* engineService.loseZoneUnlocked();
                yield* engineService.reconfigureUnlocked();
            } else if (isDefined(switched) && !switched.isDone) {
                if (yield* isEverythingConfirmed) {
                    yield* ownService.saveSwitch({ ...switched, isDone: true });
                }
            } else {
                yield* zoneRegistryRepository.remove(state.attemptLabel);
                yield* state.refreshZones();
            }
        });

        const keepDownloaded = Effect.fnUntraced(function* (download: CloudSyncDownloadInterface, records: readonly ICloudFetchedRecord[]) {
            const docs = yield* ownService.readDownload(
                records.filter(
                    ({ zoneName, recordType }) => zoneName === download.zoneName && recordType === CLOUD_SYNC_RECORDS.docRecordType
                )
            );

            docs.forEach(doc => download.records.set(doc.syncId, doc));
        });

        const takeZone = Effect.fnUntraced(function* (switched: CloudSyncSwitchRecordInterface, names: readonly string[]) {
            const download = yield* Ref.get(state.download);

            if (download?.zoneName !== switched.zone) {
                yield* restart();

                return;
            }

            const missing = names.filter(name => !download.records.has(name)).slice(0, missingBatchSize);
            const found = yield* Effect.forEach(missing, name => ownService.findRecord(scope, switched.zone, name));

            yield* keepDownloaded(download, found.filter(isDefined));

            const records = names.map(name => download.records.get(name)).filter(isDefined);

            if (isNotEmptyArray(records) && records.length === names.length) {
                const { restorePhase } = yield* stateStore.read;
                const isAdding = state.isSwitched() || restorePhase !== CloudSyncRestorePhaseEnum.NONE;

                yield* moveToZone(switched, false, isAdding ? switchRows.addToZone(records) : switchRows.replaceWithZone(records));
            }
        });

        const isOldSyncFinished = Effect.fnUntraced(function* () {
            const current = yield* Ref.get(state.session);

            return (
                !current.isReconciling &&
                !current.isHouseholdReconciling &&
                !current.isAwaitingMeta &&
                !current.isQuotaExceeded &&
                state.pushed.size + state.failedKeys.size + state.pausedLabels.size === 0 &&
                state.isFetched(scope) &&
                (!current.isSharedEngineRunning || state.isFetched(ICloudSyncScope.SHARED)) &&
                !(yield* switchRows.hasWaitingRecords)
            );
        });

        const takeOrClaim = Effect.fnUntraced(function* (switched: CloudSyncSwitchRecordInterface | null) {
            const names = switched?.isDone === true ? yield* ownService.findDocNames(switched.zone) : null;
            const download = yield* Ref.get(state.download);

            if (isDefined(switched) && isDefined(names)) {
                yield* takeZone(switched, names);
            } else if (isDefined(download)) {
                yield* restart();
            } else if (yield* isOldSyncFinished()) {
                const now = yield* Clock.currentTimeMillis;
                const { attemptZoneName } = yield* Ref.get(state.session);
                const isClaimed =
                    switched?.isDone === false &&
                    isPositiveNumber(switched.claimedAt) &&
                    now - switched.claimedAt <= takeoverAfterMilliseconds;

                if (!isClaimed) {
                    yield* claim(switched);
                } else if (switched.zone === attemptZoneName) {
                    yield* moveToZone(switched, true, switchRows.addToZone([]));
                }
            }
        });

        return {
            keepDownloaded,
            advanceUnlocked: Effect.fn('CloudSyncSwitchService.advanceUnlocked')(
                function* () {
                    const { isEngineRunning, isSwitchStopped, attemptZoneName } = yield* Ref.get(state.session);
                    const isMoved = state.isOwnZoneReady();

                    if (!isEngineRunning || isSwitchStopped || (isMoved && !isDefined(attemptZoneName))) {
                        return;
                    }

                    const switched = yield* ownService.readSwitch();

                    yield* isMoved ? confirmAttempt(switched, attemptZoneName) : takeOrClaim(switched);
                },
                Effect.catchTag('CloudSyncTransportError', () => Effect.void)
            )
        };
    })
}) {
    static readonly layer = Layer.effect(CloudSyncSwitchService, CloudSyncSwitchService.make).pipe(
        Layer.provide([
            cloudSyncDomainLayer,
            CloudSyncSessionState.layer,
            CloudSyncOwnService.layer,
            CloudSyncDrainService.layer,
            CloudSyncHouseholdService.layer,
            CloudSyncEngineService.layer
        ])
    );
}
