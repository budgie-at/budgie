import { CloudSyncStatusEnum, SyncOutboxRepository } from '@budgie/cloud-sync';
import { SyncEntityTable, SyncRepository, logAndContinue } from '@budgie/contracts';
import { resolveInitialSyncProgress } from '@budgie/sync';
import { t } from '@lingui/core/macro';
import { getTableName } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Duration from 'effect/Duration';
import * as Effect from 'effect/Effect';
import * as FiberHandle from 'effect/FiberHandle';
import * as FiberSet from 'effect/FiberSet';
import * as Layer from 'effect/Layer';
import * as Queue from 'effect/Queue';
import * as Reactivity from 'effect/reactivity/Reactivity';
import * as Ref from 'effect/Ref';
import * as Semaphore from 'effect/Semaphore';
import * as Stream from 'effect/Stream';
import { AppState, Platform } from 'react-native';

import { isDefined, isNotEmptyArray, isPositiveNumber } from '@rnw-community/shared';

import { BackgroundSyncModule } from '../../../modules/background-sync';
import { appAtomRegistry } from '../../@generic/constant/app-atom-registry.constant';
import { appStateChanges } from '../../@generic/constant/app-state-changes.constant';
import { Workload } from '../../@generic/service/workload.service';
import { cloudSyncStatusAtom } from '../../cloud-sync/constant/cloud-sync-status-atom.constant';

import type { CloudSyncStatusInterface } from '@budgie/cloud-sync';
import type { SyncEntityInterface } from '@budgie/contracts';

export class BackgroundSyncSessionService extends Context.Service<BackgroundSyncSessionService>()(
    '@budgie/app/BackgroundSyncSessionService',
    {
        make: Effect.gen(function* () {
            const cloudSyncMinPendingThreshold = 25;
            const reactivity = yield* Reactivity.Reactivity;
            const syncOutboxRepository = yield* SyncOutboxRepository;
            const syncRepository = yield* SyncRepository;
            const workload = yield* Workload;

            const createEmptyProgress = () => ({
                completedBatches: 0,
                positions: new Map<number, number | null>(),
                isCloudWidgetActive: false,
                cloudPeakPending: 0
            });

            const [activeRef, startedRef, progressRef, updateSemaphore, heartbeatFiber, streamFibers] = yield* Effect.all([
                Ref.make(false),
                Ref.make(false),
                Ref.make<{
                    readonly completedBatches: number;
                    readonly positions: ReadonlyMap<number, number | null>;
                    readonly isCloudWidgetActive: boolean;
                    readonly cloudPeakPending: number;
                }>(createEmptyProgress()),
                Semaphore.make(1),
                FiberHandle.make(),
                FiberSet.make()
            ]);

            const countAdvancedBatches = (
                previousPositions: ReadonlyMap<number, number | null>,
                nextPositions: ReadonlyMap<number, number | null>
            ): number => {
                let advancedCount = 0;

                for (const [id, previousPosition] of previousPositions) {
                    if (nextPositions.get(id) !== previousPosition) {
                        advancedCount += 1;
                    }
                }

                return advancedCount;
            };

            const toNativeProgress = (
                syncs: readonly SyncEntityInterface[],
                completedBatches: number
            ): { readonly completed: number; readonly total: number } => {
                const initialProgress = resolveInitialSyncProgress(syncs);

                if (isDefined(initialProgress?.percent)) {
                    return { completed: initialProgress.percent, total: 100 };
                }

                return { completed: completedBatches, total: 0 };
            };

            const observeNativeExpire = (nativeModule: NonNullable<typeof BackgroundSyncModule>): Stream.Stream<boolean> =>
                Stream.callback<boolean>(queue =>
                    Effect.acquireRelease(
                        Effect.sync(() =>
                            nativeModule.addListener('onExpire', () => {
                                Queue.offerUnsafe(queue, true);
                            })
                        ),
                        subscription =>
                            Effect.sync(() => {
                                subscription.remove();
                            })
                    )
                );

            const observeCloudSyncStatus = Stream.callback<CloudSyncStatusInterface>(queue =>
                Effect.acquireRelease(
                    Effect.sync(() =>
                        appAtomRegistry.subscribe(cloudSyncStatusAtom, status => {
                            Queue.offerUnsafe(queue, status);
                        })
                    ),
                    unsubscribe =>
                        Effect.sync(() => {
                            unsubscribe();
                        })
                )
            );

            const resolveProgress = (syncs: readonly SyncEntityInterface[]) =>
                Ref.updateAndGet(progressRef, previous => {
                    const nextPositions = new Map(syncs.map(sync => [sync.id, sync.backwardSyncFromAt?.getTime() ?? null]));

                    return {
                        ...previous,
                        completedBatches: previous.completedBatches + countAdvancedBatches(previous.positions, nextPositions),
                        positions: nextPositions
                    };
                }).pipe(Effect.map(({ completedBatches }) => toNativeProgress(syncs, completedBatches)));

            const resolveCloudSyncWork = Effect.gen(function* () {
                const cloudSyncStatus = appAtomRegistry.get(cloudSyncStatusAtom);
                if (Platform.OS !== 'ios' || cloudSyncStatus.status !== CloudSyncStatusEnum.SYNCING) {
                    yield* Ref.update(progressRef, previous => ({
                        ...previous,
                        isCloudWidgetActive: false,
                        cloudPeakPending: 0
                    }));

                    return null;
                }

                const pendingUploadCount = yield* syncOutboxRepository.countPending;

                return yield* Ref.modify(progressRef, previous => {
                    const shouldActivate =
                        previous.isCloudWidgetActive ||
                        !cloudSyncStatus.isInitialFetchComplete ||
                        pendingUploadCount >= cloudSyncMinPendingThreshold;

                    if (!shouldActivate) {
                        return [null, { ...previous, isCloudWidgetActive: false, cloudPeakPending: 0 }];
                    }

                    const nextPeak = isPositiveNumber(pendingUploadCount)
                        ? Math.max(previous.cloudPeakPending, pendingUploadCount)
                        : previous.cloudPeakPending;
                    const nextProgress = isPositiveNumber(nextPeak)
                        ? { completed: Math.max(0, nextPeak - pendingUploadCount), total: nextPeak }
                        : { completed: cloudSyncStatus.fetchedRecordCount, total: 0 };

                    return [nextProgress, { ...previous, isCloudWidgetActive: true, cloudPeakPending: nextPeak }];
                });
            });

            const resolveSessionPayload = (syncs: readonly SyncEntityInterface[]) =>
                Effect.gen(function* () {
                    const cloudProgress = yield* resolveCloudSyncWork;

                    if (isNotEmptyArray(syncs)) {
                        const { completed, total } = yield* resolveProgress(syncs);

                        return {
                            title: t`Syncing bank history`,
                            subtitle: t`Your transactions keep importing in the background`,
                            completed,
                            total
                        };
                    }

                    if (isDefined(cloudProgress)) {
                        yield* Ref.update(progressRef, previous => ({
                            ...previous,
                            completedBatches: 0,
                            positions: new Map()
                        }));

                        return {
                            title: t`Syncing with iCloud`,
                            subtitle: t`Your data keeps syncing in the background`,
                            completed: cloudProgress.completed,
                            total: cloudProgress.total
                        };
                    }

                    return null;
                });

            const interruptIfBackground = Effect.suspend(() =>
                AppState.currentState === 'active' ? Effect.void : workload.interruptBackground
            );

            const stopHeartbeat = FiberHandle.clear(heartbeatFiber);

            const stopSession = (nativeModule: NonNullable<typeof BackgroundSyncModule>) =>
                Effect.gen(function* () {
                    yield* Ref.set(progressRef, createEmptyProgress());
                    yield* Effect.promise(() => nativeModule.stop());
                    const wasActive = yield* Ref.getAndSet(activeRef, false);
                    if (wasActive) {
                        yield* interruptIfBackground;
                    }
                    yield* stopHeartbeat;

                    return false;
                });

            const applySyncSession = (syncs: readonly SyncEntityInterface[], forceRestart: boolean, skipStopIfInactive = false) =>
                updateSemaphore.withPermit(
                    Effect.gen(function* () {
                        const nativeModule = BackgroundSyncModule;
                        if (!isDefined(nativeModule)) {
                            yield* Ref.set(activeRef, false);
                            yield* stopHeartbeat;

                            return false;
                        }

                        const payload = yield* resolveSessionPayload(syncs);
                        if (!isDefined(payload)) {
                            const isCurrentlyActive = yield* Ref.get(activeRef);
                            if (skipStopIfInactive && !isCurrentlyActive) {
                                yield* Ref.set(progressRef, createEmptyProgress());

                                return false;
                            }

                            return yield* stopSession(nativeModule);
                        }

                        const isActive = yield* Effect.promise(() =>
                            nativeModule.update(payload.title, payload.subtitle, payload.completed, payload.total, forceRestart)
                        );
                        const wasActive = yield* Ref.getAndSet(activeRef, isActive);
                        if (wasActive && !isActive) {
                            yield* interruptIfBackground;
                        }

                        if (!isActive) {
                            yield* stopHeartbeat;
                        }

                        return isActive;
                    })
                );

            const startHeartbeat = Effect.suspend(() =>
                Platform.OS === 'ios'
                    ? FiberHandle.run(
                          heartbeatFiber,
                          Effect.sleep(Duration.seconds(10)).pipe(
                              Effect.andThen(Ref.get(activeRef)),
                              Effect.tap(isActive =>
                                  isActive
                                      ? syncRepository.getAllPendingBackwardSyncs.pipe(
                                            Effect.flatMap(syncs => applySyncSession(syncs, false)),
                                            logAndContinue
                                        )
                                      : Effect.void
                              ),
                              Effect.repeat({ while: isActive => isActive })
                          ),
                          { onlyIfMissing: true }
                      ).pipe(Effect.asVoid)
                    : Effect.void
            );

            const syncSession = (syncs: readonly SyncEntityInterface[], forceRestart: boolean, skipStopIfInactive = false) =>
                applySyncSession(syncs, forceRestart, skipStopIfInactive).pipe(
                    Effect.tap(isActive => (isActive ? startHeartbeat : Effect.void))
                );

            const ensureActive = Effect.fn('BackgroundSyncSessionService.ensureActive')(function* (forceRestart: boolean = false) {
                const syncs = yield* syncRepository.getAllPendingBackwardSyncs;

                return yield* syncSession(syncs, forceRestart);
            });

            const handleExpire = Effect.flatMap(Ref.getAndSet(activeRef, false), wasActive =>
                (wasActive ? interruptIfBackground : Effect.void).pipe(Effect.andThen(stopHeartbeat))
            );

            return {
                ensureActive,
                isActive: Ref.get(activeRef),
                start: Effect.fn('BackgroundSyncSessionService.start')(function* () {
                    const nativeModule = BackgroundSyncModule;
                    if (!isDefined(nativeModule)) {
                        return;
                    }

                    const alreadyStarted = yield* Ref.getAndSet(startedRef, true);
                    if (alreadyStarted) {
                        return;
                    }

                    yield* FiberSet.run(
                        streamFibers,
                        observeNativeExpire(nativeModule).pipe(
                            Stream.runForEach(() => handleExpire),
                            logAndContinue
                        )
                    );

                    yield* FiberSet.run(
                        streamFibers,
                        appStateChanges.pipe(
                            Stream.filter(state => state === 'active'),
                            Stream.runForEach(() => logAndContinue(ensureActive(true))),
                            logAndContinue
                        )
                    );

                    yield* FiberSet.run(
                        streamFibers,
                        reactivity.stream([getTableName(SyncEntityTable)], syncRepository.getAllPendingBackwardSyncs).pipe(
                            Stream.runForEach(syncs => logAndContinue(syncSession(syncs, false, true))),
                            logAndContinue
                        )
                    );

                    yield* FiberSet.run(
                        streamFibers,
                        observeCloudSyncStatus.pipe(
                            Stream.filter(() => Platform.OS === 'ios'),
                            Stream.runForEach(() =>
                                logAndContinue(
                                    syncRepository.getAllPendingBackwardSyncs.pipe(Effect.flatMap(syncs => syncSession(syncs, false, true)))
                                )
                            ),
                            logAndContinue
                        )
                    );
                })
            };
        })
    }
) {
    static readonly layer = Layer.effect(BackgroundSyncSessionService, BackgroundSyncSessionService.make).pipe(
        Layer.provide([SyncOutboxRepository.layer, SyncRepository.layer, Workload.layer])
    );
}
