import { vi } from 'bun:test';

import { SyncRecordRepository } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Deferred from 'effect/Deferred';
import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';
import * as FetchHttpClient from 'effect/http/FetchHttpClient';
import * as Layer from 'effect/Layer';

import { DatabaseMaintenanceService } from '../src/@generic/drizzle/service/database-maintenance.service';
import { Workload } from '../src/@generic/service/workload.service';

import { inertDbLayer } from './fixture/inert-db-layer';

vi.mock('@effect/sql-sqlite-react-native/SqliteClient', async () => ({ withAsyncQuery: (await import('effect/Function')).identity }));

const packWith = (packStoredChunk: (afterRowId: number) => Effect.Effect<number | null>) =>
    Effect.flatMap(DatabaseMaintenanceService.make, service => service.packSyncRecords()).pipe(
        Effect.provide(Layer.mock(SyncRecordRepository)({ packStoredChunk }))
    );

const testLayer = Workload.layer.pipe(Layer.provideMerge(Layer.mergeAll(inertDbLayer, FetchHttpClient.layer)));

describe('DatabaseMaintenanceService.packSyncRecords', () => {
    it.layer(testLayer, { excludeTestServices: true })('in the work lane', it => {
        it.effect('continues after the last packed row until none is left', () =>
            Effect.gen(function* () {
                const cursors: number[] = [];

                yield* packWith(afterRowId =>
                    Effect.sync(() => {
                        cursors.push(afterRowId);

                        return afterRowId < 20 ? afterRowId + 10 : null;
                    })
                );

                expect(cursors).toEqual([0, 10, 20]);
            })
        );

        it.effect('resumes a queued batch that going to the background cancelled', () =>
            Effect.gen(function* () {
                const workload = yield* Workload;
                const isReleased = yield* Deferred.make<void>();
                const cursors: number[] = [];

                yield* Effect.forkChild(workload.run(Deferred.await(isReleased)));
                yield* Effect.sleep(5);

                const packing = yield* Effect.forkChild(
                    packWith(afterRowId =>
                        Effect.sync(() => {
                            cursors.push(afterRowId);

                            return null;
                        })
                    )
                );

                yield* Effect.sleep(5);
                yield* workload.interruptBackground;
                yield* Deferred.succeed(isReleased, void 0);
                yield* Effect.sleep(20);
                expect(cursors).toEqual([]);

                yield* workload.run(Effect.void);
                yield* Fiber.join(packing);
                expect(cursors).toEqual([0]);
            })
        );

        it.effect('lets user work in between batches and pauses while the lane is blocked', () =>
            Effect.gen(function* () {
                const workload = yield* Workload;
                let packed = 0;

                yield* Effect.forkChild(
                    packWith(afterRowId =>
                        Effect.sleep(5).pipe(
                            Effect.map(() => {
                                packed += 1;

                                return afterRowId + 10;
                            })
                        )
                    )
                );
                yield* Effect.sleep(20);
                expect(yield* workload.runUser(Effect.succeed('imported'))).toBe('imported');

                yield* workload.block;
                yield* workload.awaitForegroundIdle;
                const packedWhenBlocked = packed;

                yield* Effect.sleep(50);
                expect(packed).toBe(packedWhenBlocked);

                yield* workload.unblock;
                yield* workload.run(Effect.void);
                yield* Effect.sleep(50);
                expect(packed).toBeGreaterThan(packedWhenBlocked);
            })
        );
    });
});
