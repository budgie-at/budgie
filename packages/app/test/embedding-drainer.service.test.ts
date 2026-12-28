import { vi } from 'bun:test';

import { EmbeddingIndexService, TransactionEmbeddingRepository } from '@budgie/categorization';
import { DbError, TransactionRepository } from '@budgie/contracts';
import { expect, it } from '@effect/vitest';
import * as Cause from 'effect/Cause';
import * as Deferred from 'effect/Deferred';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Fiber from 'effect/Fiber';
import * as FetchHttpClient from 'effect/http/FetchHttpClient';
import * as Layer from 'effect/Layer';
import * as Semaphore from 'effect/Semaphore';
import * as TestClock from 'effect/testing/TestClock';

import { appAtomRegistry } from '../src/@generic/constant/app-atom-registry.constant';
import { Workload } from '../src/@generic/service/workload.service';
import { embeddingProgressSnapshotAtom } from '../src/ai/constant/ai-snapshot-atoms.constant';
import { embeddingDrainerSnapshotAtom } from '../src/ai/constant/embedding-drainer-snapshot-atom.constant';
import { AiSubsystemCardStateEnum } from '../src/ai/enum/ai-subsystem-card-state.enum';
import { DrainerStateEnum } from '../src/ai/enum/drainer-state.enum';
import { AiModelResidencyService } from '../src/ai/service/ai-model-residency.service';
import { EmbeddingDrainerService } from '../src/ai/service/embedding-drainer.service';
import { EmbeddingProgressStore } from '../src/ai/store/embedding-progress.store';
import { buildSubsystemSnapshot } from '../src/ai/utils/build-subsystem-snapshot.util';

import { inertDbLayer } from './fixture/inert-db-layer';

vi.mock('../src/ai/service/ai-model-residency.service', () => import('./fixture/ai-model-residency-service-module'));
vi.mock('../src/ai/service/embedding.service', async () => ({
    LocalEmbeddingService: { invokerLayer: (await import('effect/Layer')).empty }
}));
vi.mock('expo-constants', () => import('./fixture/expo-constants-module'));
vi.mock('react-native', () => ({ AppState: { currentState: 'active' } }));

it.effect('commits the in-flight embedding flush before propagating a boost interruption', () =>
    Effect.gen(function* () {
        const entered = yield* Deferred.make<void>();
        const commit = yield* Deferred.make<void>();
        const reading = yield* Deferred.make<void>();
        const finish = yield* Deferred.make<void>();
        const events: string[] = [];
        const index = {
            next: () => Effect.succeed([Effect.void]),
            countPending: Effect.succeed(1),
            flush: Effect.gen(function* () {
                if (events.length === 0) {
                    events.push('splice');
                    yield* Deferred.succeed(entered, undefined);
                    yield* Deferred.await(commit);
                    events.push('commit');
                }
            })
        };
        const service = yield* EmbeddingDrainerService.make.pipe(
            Effect.provide([
                Layer.mock(EmbeddingIndexService)({ merchant: index, comment: index, clearStaleFlags: Effect.void }),
                Layer.mock(EmbeddingProgressStore)({
                    snapshot: embeddingProgressSnapshotAtom,
                    refresh: () => Effect.void,
                    refreshPending: () =>
                        Effect.gen(function* () {
                            events.push('progress');
                            yield* Deferred.succeed(reading, undefined);
                            yield* Deferred.await(finish);

                            return 0;
                        })
                }),
                Layer.mock(AiModelResidencyService)({
                    drainLock: Semaphore.makeUnsafe(1),
                    acquire: () => Effect.succeed(true),
                    release: () => Effect.sync(() => void events.push('release'))
                })
            ])
        );
        const [merchant] = service.drainers;
        yield* merchant.start();
        const boosting = yield* Effect.forkChild(service.boost());
        yield* Deferred.await(entered);
        yield* Effect.forkChild(Fiber.interrupt(boosting));
        yield* TestClock.adjust(1);
        yield* Deferred.succeed(commit, undefined);
        yield* Deferred.await(reading);
        const idle = yield* Effect.forkChild(merchant.whenIdle());
        yield* TestClock.adjust(1);
        expect(idle.pollUnsafe()).toBeUndefined();
        yield* Deferred.succeed(finish, undefined);
        yield* TestClock.adjust(1);
        yield* Fiber.join(idle);
        const exit = yield* Fiber.await(boosting);
        expect(Exit.isFailure(exit) && Cause.hasInterrupts(exit.cause)).toBe(true);
        expect(events).toEqual(['splice', 'commit', 'release', 'progress']);
        expect(appAtomRegistry.get(merchant.snapshot).state).toBe(DrainerStateEnum.IDLE);
    }).pipe(Effect.scoped, Effect.provide(Workload.layer.pipe(Layer.provideMerge([inertDbLayer, FetchHttpClient.layer]))))
);

for (const [refreshBeforeBoost, failures] of [
    [false, 0],
    [true, 0],
    [true, 1],
    [true, 2]
] as const) {
    it.effect(
        `publishes the completed Learning card within one second after ${failures} failed final counts with a warm snapshot ${refreshBeforeBoost}`,
        () =>
            Effect.gen(function* () {
                yield* TestClock.adjust(1000);
                let pending = 20;
                let progressReads = 0;
                let failed = 0;
                const progress = yield* EmbeddingProgressStore.make.pipe(
                    Effect.provide([
                        Layer.mock(TransactionRepository)({ countAllActive: Effect.succeed(20) }),
                        Layer.mock(TransactionEmbeddingRepository)({
                            countPending: Effect.gen(function* () {
                                progressReads += 1;
                                if (pending === 0 && failed < failures) {
                                    failed += 1;

                                    return yield* DbError.make({ cause: new Error('busy') });
                                }

                                return pending;
                            })
                        })
                    ])
                );
                const service = yield* EmbeddingDrainerService.make.pipe(
                    Effect.provideService(EmbeddingProgressStore, progress),
                    Effect.provide([
                        Layer.mock(EmbeddingIndexService)({
                            merchant: {
                                next: limit =>
                                    Effect.succeed(
                                        Array.from({ length: Math.min(limit, pending) }, () =>
                                            Effect.sync(() => {
                                                pending -= 1;
                                            })
                                        )
                                    ),
                                countPending: Effect.sync(() => pending),
                                flush: Effect.void
                            },
                            comment: { next: () => Effect.succeed([]), countPending: Effect.succeed(0), flush: Effect.void },
                            clearStaleFlags: Effect.void
                        }),
                        Layer.mock(AiModelResidencyService)({
                            drainLock: Semaphore.makeUnsafe(1),
                            acquire: () => Effect.succeed(true),
                            release: () => Effect.void
                        })
                    ])
                );
                yield* service.start();
                if (refreshBeforeBoost) {
                    yield* progress.refresh();
                }
                const boosting = yield* Effect.forkChild(service.boost());
                yield* TestClock.adjust(250);
                expect(boosting.pollUnsafe()).toMatchObject({ _tag: 'Success' });
                const drainer = appAtomRegistry.get(embeddingDrainerSnapshotAtom);
                expect(drainer.pending).toBe(0);
                const card = buildSubsystemSnapshot(drainer, appAtomRegistry.get(embeddingProgressSnapshotAtom), {
                    boosting: 'Rebuilding learning',
                    working: 'Learning transactions',
                    ready: 'Learning up to date'
                });
                expect(card).toMatchObject({ state: AiSubsystemCardStateEnum.READY, pending: 0, percent: 100, total: 20 });
                expect(failed).toBe(failures);
                expect(progressReads).toBeLessThanOrEqual(2 + failures);
            }).pipe(Effect.scoped, Effect.provide(Workload.layer.pipe(Layer.provideMerge([inertDbLayer, FetchHttpClient.layer]))))
    );
}
