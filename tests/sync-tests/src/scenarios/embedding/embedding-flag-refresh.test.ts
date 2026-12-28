import { appAtomRegistry } from '@app/@generic/constant/app-atom-registry.constant';
import { DatabaseChangeService } from '@app/@generic/drizzle/service/database-change.service';
import { Workload } from '@app/@generic/service/workload.service';
import { AiSubsystemNameEnum } from '@app/ai/enum/ai-subsystem-name.enum';
import { DrainerModelLeaseEnum } from '@app/ai/enum/drainer-model-lease.enum';
import { DrainerStateEnum } from '@app/ai/enum/drainer-state.enum';
import { AiModelResidencyService } from '@app/ai/service/ai-model-residency.service';
import { makeDrainer } from '@app/ai/service/drainer.service';
import { makeTestDatabase } from '@budgie-at/test-kit';
import { EmbeddingIndexService, EmbeddingInvoker, TransactionEmbeddingRepository } from '@budgie/categorization';
import { Db, MerchantEmbeddingEntityTable, TransactionEntityTable } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import { eq, inArray } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as FetchHttpClient from 'effect/http/FetchHttpClient';
import * as Layer from 'effect/Layer';
import * as Atom from 'effect/reactivity/Atom';
import * as Reactivity from 'effect/reactivity/Reactivity';
import * as Semaphore from 'effect/Semaphore';
import * as Stream from 'effect/Stream';
import * as TestClock from 'effect/testing/TestClock';

import { seed, testDb } from '../../harness';

import type { DrainerSnapshotInterface } from '@app/ai/interface/drainer-snapshot.interface';
import type { AiInvokeError } from '@budgie/ai';
import type { DbError } from '@budgie/contracts';

const databaseLayer = Layer.effect(
    Db,
    Effect.flatMap(DatabaseChangeService, databaseChangeService =>
        makeTestDatabase(testDb.$client, undefined, databaseChangeService.record)
    )
).pipe(Layer.provideMerge(DatabaseChangeService.layer.pipe(Layer.provide(Reactivity.layer))));

const embeddingLayer = Layer.mergeAll(
    TransactionEmbeddingRepository.layer,
    EmbeddingIndexService.layer.pipe(
        Layer.provide(Layer.succeed(EmbeddingInvoker, { embed: () => Effect.die(new Error('Every seeded merchant is already embedded')) }))
    ),
    Workload.layer,
    Layer.mock(AiModelResidencyService)({ drainLock: Semaphore.makeUnsafe(1) })
).pipe(Layer.provideMerge(Layer.merge(databaseLayer, FetchHttpClient.layer)));

const seedFlaggedExpenses = Effect.fnUntraced(function* (expenseCount: number) {
    const account = yield* seed.account();
    const category = yield* seed.category('Coffee');
    const transactionIds = yield* Effect.forEach(
        Array.from({ length: expenseCount }, (_, index) => `Merchant ${index}`),
        title =>
            Effect.gen(function* () {
                const { id } = yield* seed.manualExpense({
                    accountId: account.id,
                    amount: 1_000,
                    categoryId: category.id,
                    operatedAt: new Date('2026-01-03T09:00:00Z'),
                    title
                });

                yield* testDb.insert(MerchantEmbeddingEntityTable).values({ title, categoryId: category.id });

                return id;
            })
    );

    yield* testDb.update(TransactionEntityTable).set({ needsEmbedding: true }).where(inArray(TransactionEntityTable.id, transactionIds));

    return transactionIds;
});

const collectChanges = Effect.gen(function* () {
    const databaseChangeService = yield* DatabaseChangeService;
    const changes: ReadonlyArray<string>[] = [];

    yield* Stream.runForEach(databaseChangeService.changes, tableNames => Effect.sync(() => void changes.push(tableNames))).pipe(
        Effect.forkScoped
    );
    yield* Effect.yieldNow;

    return changes;
});

const advance = (millis: number) => TestClock.adjust(`${millis} millis`);

describe('embedding/embedding-flag-refresh', () => {
    it.effect('clears the flag without announcing a transactions change', () =>
        Effect.gen(function* () {
            const transactionEmbeddingRepository = yield* TransactionEmbeddingRepository;
            const [firstId, secondId, thirdId] = yield* seedFlaggedExpenses(3);
            yield* testDb.update(TransactionEntityTable).set({ title: '', comment: '' }).where(eq(TransactionEntityTable.id, thirdId));
            const changes = yield* collectChanges;

            yield* transactionEmbeddingRepository.clearNeedsEmbedding([firstId]);
            expect(yield* transactionEmbeddingRepository.countPending).toBe(2);

            yield* transactionEmbeddingRepository.clearStaleFlags;
            expect(yield* transactionEmbeddingRepository.countPending).toBe(1);

            yield* transactionEmbeddingRepository.clearNeedsEmbedding([secondId, thirdId]);
            yield* advance(1000);

            expect(changes).toEqual([]);
        }).pipe(Effect.scoped, Effect.provide(embeddingLayer))
    );

    it.effect('announces transactions when the flag is set or a visible column changes next to a clear', () =>
        Effect.gen(function* () {
            const transactionEmbeddingRepository = yield* TransactionEmbeddingRepository;
            const [firstId, secondId] = yield* seedFlaggedExpenses(2);
            const changes = yield* collectChanges;

            yield* transactionEmbeddingRepository.clearNeedsEmbedding([firstId, secondId]);
            yield* transactionEmbeddingRepository.markForEmbeddingByIds([firstId]);
            yield* advance(50);
            expect(changes).toEqual([['transactions']]);

            yield* transactionEmbeddingRepository.touchAndMarkForEmbeddingByIds([secondId]);
            yield* advance(50);
            expect(changes).toEqual([['transactions'], ['transactions']]);

            yield* Db.transaction(transactionEmbeddingRepository.clearNeedsEmbedding([secondId]));
            yield* advance(50);
            expect(changes).toEqual([['transactions'], ['transactions']]);

            yield* Db.transaction(
                transactionEmbeddingRepository
                    .clearNeedsEmbedding([firstId])
                    .pipe(
                        Effect.andThen(
                            Db.query(db =>
                                db.update(TransactionEntityTable).set({ title: 'Edited' }).where(eq(TransactionEntityTable.id, firstId))
                            )
                        )
                    )
            );
            yield* advance(50);
            expect(changes).toEqual([['transactions'], ['transactions'], ['transactions']]);
        }).pipe(Effect.scoped, Effect.provide(embeddingLayer))
    );

    it.effect('drains a whole backlog, stays idle after its own clears and wakes for a newly marked payment', () =>
        Effect.gen(function* () {
            const embeddingIndexService = yield* EmbeddingIndexService;
            const transactionEmbeddingRepository = yield* TransactionEmbeddingRepository;
            const [firstId] = yield* seedFlaggedExpenses(23);
            const changes = yield* collectChanges;
            const fetchedCounts: number[] = [];
            const drainer = yield* makeDrainer<DbError | AiInvokeError>(
                {
                    subsystem: AiSubsystemNameEnum.EMBEDDING,
                    modelLeaseMode: Effect.succeed(DrainerModelLeaseEnum.NONE),
                    relaxedIntervalMs: 2500,
                    relaxedBatchSize: 5,
                    boostBatchSize: 15,
                    yieldEveryRows: 3,
                    snapshot: Atom.keepAlive(
                        Atom.make<DrainerSnapshotInterface>({ state: DrainerStateEnum.IDLE, pending: 23, errorMessage: null })
                    ),
                    fetchPending: limit =>
                        Effect.tap(embeddingIndexService.merchant.next(limit), rows =>
                            Effect.sync(() => void fetchedCounts.push(rows.length))
                        ),
                    countPending: embeddingIndexService.merchant.countPending,
                    afterBatch: embeddingIndexService.merchant.flush
                },
                yield* AiModelResidencyService
            );

            yield* drainer.start();
            yield* Effect.forEach(Array.from({ length: 6 }), () => advance(2501), { discard: true });

            expect(fetchedCounts).toEqual([5, 5, 5, 5, 3]);
            expect(yield* transactionEmbeddingRepository.countPending).toBe(0);
            expect(appAtomRegistry.get(drainer.snapshot).pending).toBe(0);
            expect(changes.flat()).not.toContain('transactions');

            yield* transactionEmbeddingRepository.markForEmbeddingByIds([firstId]);
            yield* advance(100);

            expect(fetchedCounts).toEqual([5, 5, 5, 5, 3, 1]);
            expect(yield* transactionEmbeddingRepository.countPending).toBe(0);
        }).pipe(Effect.scoped, Effect.provide(embeddingLayer))
    );
});
