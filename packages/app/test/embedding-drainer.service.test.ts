import { vi } from 'bun:test';

import { EmbeddingIndexService } from '@budgie/categorization';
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
import { DrainerStateEnum } from '../src/ai/enum/drainer-state.enum';
import { AiModelResidencyService } from '../src/ai/service/ai-model-residency.service';
import { EmbeddingDrainerService } from '../src/ai/service/embedding-drainer.service';
import { EmbeddingProgressStore } from '../src/ai/store/embedding-progress.store';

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
                Layer.mock(EmbeddingProgressStore)({ snapshot: embeddingProgressSnapshotAtom, refresh: () => Effect.void }),
                Layer.mock(AiModelResidencyService)({
                    drainLock: Semaphore.makeUnsafe(1),
                    acquire: () => Effect.succeed(true),
                    release: () => Effect.sync(() => void events.push('release'))
                })
            ])
        );
        const [merchant] = service.drainers;
        yield* merchant.start();
        const boosting = yield* Effect.forkChild(merchant.boost());
        yield* Deferred.await(entered);
        yield* Effect.forkChild(Fiber.interrupt(boosting));
        yield* TestClock.adjust(1);
        yield* Deferred.succeed(commit, undefined);
        yield* TestClock.adjust(1);
        const exit = yield* Fiber.await(boosting);
        expect(Exit.isFailure(exit) && Cause.hasInterrupts(exit.cause)).toBe(true);
        expect(events).toEqual(['splice', 'commit', 'release']);
        expect(appAtomRegistry.get(merchant.snapshot).state).toBe(DrainerStateEnum.IDLE);
    }).pipe(Effect.scoped, Effect.provide(Workload.layer.pipe(Layer.provideMerge([inertDbLayer, FetchHttpClient.layer]))))
);
