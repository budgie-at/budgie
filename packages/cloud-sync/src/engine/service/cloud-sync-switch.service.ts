import { Db, PERSONAL_SYNC_ZONE, SyncIdentityRepository, SyncZoneRegistryRepository, generateSyncId } from '@budgie/contracts';
import * as Clock from 'effect/Clock';
import * as Context from 'effect/Context';
import * as Duration from 'effect/Duration';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Layer from 'effect/Layer';
import * as Ref from 'effect/Ref';

import { isDefined, isEmptyArray, isNotEmptyArray } from '@rnw-community/shared';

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

import type { SyncStoredDocInterface } from '../../own/interface/sync-stored-doc.interface';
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
        const state = yield* CloudSyncSessionState;
        const ownService = yield* CloudSyncOwnService;
        const drainService = yield* CloudSyncDrainService;
        const engineService = yield* CloudSyncEngineService;
        const householdService = yield* CloudSyncHouseholdService;
        const scope = ICloudSyncScope.PRIVATE;
        const takeoverAfterMilliseconds = Duration.toMillis(Duration.days(7));

        const restart = Effect.fnUntraced(function* () {
            yield* drainService.stopEngineUnlocked();
            yield* engineService.reconfigureUnlocked();
        });

        const moveToZone = Effect.fnUntraced(function* (
            zoneName: string,
            attemptZoneName: string | null,
            writeRows: ReturnType<typeof switchRows.addToZone>
        ) {
            const moved = yield* Effect.exit(
                Effect.gen(function* () {
                    yield* safetyCopy.createForSwitch;
                    yield* stateStore.update({
                        stateSerialization: null,
                        sharedStateSerialization: null,
                        isHouseholdCleanupPending: false,
                        householdOwnerDisplayName: null
                    });
                    yield* drainService.stopEngineUnlocked();
                    yield* Db.transaction(
                        Effect.gen(function* () {
                            yield* ownService.forgetFamily;
                            yield* writeRows;
                            yield* state.registerPrivateZone(PERSONAL_SYNC_ZONE, zoneName);

                            if (isDefined(attemptZoneName)) {
                                yield* state.registerPrivateZone(state.attemptLabel, attemptZoneName);
                            }
                        })
                    );
                    yield* stateStore.update({ restorePhase: CloudSyncRestorePhaseEnum.NONE });
                })
            );

            if (Exit.isFailure(moved)) {
                yield* Effect.logError(moved.cause);
                yield* state.patch({ isSwitchStopped: true });
            }

            yield* restart();

            yield* Exit.isFailure(moved)
                ? state.patch(state.failurePatch(CloudSyncStageEnum.SYNC, ICloudErrorCode.UNKNOWN))
                : householdService.discoverHouseholdUnlocked();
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

        const confirmAttempt = Effect.fnUntraced(function* (
            switched: CloudSyncSwitchRecordInterface | null,
            attemptZoneName: string | null
        ) {
            if (switched?.zone !== attemptZoneName) {
                yield* drainService.stopEngineUnlocked();
                yield* engineService.loseZoneUnlocked();
                yield* engineService.reconfigureUnlocked();
            } else if (isDefined(switched) && !switched.isDone) {
                yield* ownService.saveSwitch({ ...switched, isDone: true });
            } else {
                yield* zoneRegistryRepository.remove(state.attemptLabel);
                yield* state.refreshZones();
            }
        });

        const findDocNames = (zoneName: string) =>
            transport.fetchZoneInventory(scope, zoneName).pipe(
                Effect.map(records =>
                    records.filter(({ recordType }) => recordType === CLOUD_SYNC_RECORDS.docRecordType).map(({ recordName }) => recordName)
                ),
                Effect.catchIf(
                    ({ code }) => code === ICloudErrorCode.ZONE_NOT_FOUND || code === ICloudErrorCode.USER_DELETED_ZONE,
                    () => Effect.succeed(null)
                )
            );

        const takeZone = Effect.fnUntraced(function* (switched: CloudSyncSwitchRecordInterface) {
            const names = yield* findDocNames(switched.zone);
            const download = yield* Ref.get(state.download);

            if (!isDefined(names)) {
                yield* claim(switched);
            } else if (download?.zoneName !== switched.zone) {
                yield* restart();
            } else if (isNotEmptyArray(names) && names.every(name => download.records.has(name))) {
                const records = names.map(name => download.records.get(name)).filter(isDefined) satisfies readonly SyncStoredDocInterface[];
                const { restorePhase } = yield* stateStore.read;

                yield* moveToZone(
                    switched.zone,
                    null,
                    state.isSwitched() || restorePhase !== CloudSyncRestorePhaseEnum.NONE
                        ? switchRows.addToZone(records)
                        : switchRows.replaceWithZone(records)
                );
            }
        });

        const isOldSyncFinished = Effect.fnUntraced(function* () {
            const current = yield* Ref.get(state.session);

            return (
                !current.isReconciling &&
                !current.isHouseholdReconciling &&
                !current.isAwaitingMeta &&
                !current.isQuotaExceeded &&
                state.pushed.size + state.pausedLabels.size === 0 &&
                state.fetchedScopes.has(scope) &&
                (!current.isSharedEngineRunning || state.fetchedScopes.has(ICloudSyncScope.SHARED)) &&
                !(yield* switchRows.hasWaitingRecords)
            );
        });

        const isEverythingConfirmed = Effect.suspend(() =>
            state.sentDocs.size === 0 ? Effect.map(ownRecordService.findUploads(1), isEmptyArray) : Effect.succeed(false)
        );

        return {
            advanceUnlocked: Effect.fn('CloudSyncSwitchService.advanceUnlocked')(
                function* () {
                    const { isEngineRunning, isSwitchStopped, attemptZoneName } = yield* Ref.get(state.session);
                    const isMoved = state.isOwnZoneReady();
                    const isWaiting = isMoved && (!isDefined(attemptZoneName) || !(yield* isEverythingConfirmed));

                    if (!isEngineRunning || isSwitchStopped || isWaiting) {
                        return;
                    }

                    const switched = yield* ownService.readSwitch();

                    if (isMoved) {
                        yield* confirmAttempt(switched, attemptZoneName);
                    } else if (isDefined(switched) && switched.zone === attemptZoneName) {
                        yield* moveToZone(attemptZoneName, attemptZoneName, switchRows.addToZone([]));
                    } else if (switched?.isDone === true) {
                        yield* takeZone(switched);
                    } else if (yield* isOldSyncFinished()) {
                        const now = yield* Clock.currentTimeMillis;

                        yield* isDefined(switched) && now - switched.claimedAt <= takeoverAfterMilliseconds ? Effect.void : claim(switched);
                    }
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
