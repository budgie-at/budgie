import { EmbeddingIndexService, EmbeddingInvoker, TransactionEmbeddingRepository } from '@budgie/categorization';
import { Db, TransactionEntityTable, TransactionTagsEntityTable } from '@budgie/contracts';
import { expect, it } from '@effect/vitest';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { seed, testDb, TestLayer } from '../../harness';

const layer = Layer.mergeAll(
    TransactionEmbeddingRepository.layer,
    EmbeddingIndexService.layer.pipe(
        Layer.provide(
            Layer.succeed(EmbeddingInvoker, {
                embed: () => Effect.succeed(Array.from({ length: 768 }, () => 0.5))
            })
        )
    ),
    TestLayer
);

for (const kind of ['merchant', 'comment'] as const) {
    const merchant = kind === 'merchant';
    const seedTarget = Effect.gen(function* () {
        yield* testDb.$client.unsafe(`CREATE TABLE IF NOT EXISTS ${kind}_embedding_vec (rowid INTEGER PRIMARY KEY, embedding TEXT)`);
        const account = yield* seed.account();
        const categories = yield* Effect.forEach(['First', 'Second', 'Third'], title => seed.category(title));
        const target = yield* seed.manualExpense({
            accountId: account.id,
            amount: 300,
            ...(merchant ? { title: 'Cafe' } : { comment: 'Cafe' }),
            entries: categories.map(category => ({ amount: 100, categoryId: category.id })),
            operatedAt: new Date('2026-01-03T09:00:00Z')
        });
        const flags = yield* TransactionEmbeddingRepository;
        yield* flags.markForEmbeddingByIds([target.id]);
        const index = (yield* EmbeddingIndexService)[kind];

        return { target, flags, index, account, categories };
    });
    const learned = Db.unsafeRead<{ label: string; tag: number | null }>(`
        SELECT e.${merchant ? 'title' : 'comment'} label, t.tag_id tag
        FROM ${kind}_embeddings e LEFT JOIN ${kind}_embedding_tags t ON t.${kind}_embedding_id = e.id
    `);

    const expectIndexed = Effect.fnUntraced(function* (label: string, tag: number) {
        expect(yield* (yield* TransactionEmbeddingRepository).countPending).toBe(0);
        expect(yield* learned).toEqual(Array.from({ length: 3 }, () => ({ label, tag })));
    });

    it.effect(`${kind} keeps a split queued across batches and startup until every category is indexed`, () =>
        Effect.gen(function* () {
            const { target, flags, index } = yield* seedTarget;
            const tag = yield* seed.tag('Lunch');
            yield* seed.transactionTag(target.id, tag.id);
            for (const remaining of [1, 1, 0]) {
                yield* Effect.all(yield* index.next(1));
                yield* index.flush;
                yield* flags.clearStaleFlags;
                expect(yield* flags.countPending).toBe(remaining);
            }
            yield* expectIndexed('Cafe', tag.id);
        }).pipe(Effect.provide(layer))
    );

    it.effect(`${kind} keeps tags shared with a split wider than the batch`, () =>
        Effect.gen(function* () {
            const { target, flags, index, account, categories } = yield* seedTarget;
            const other = yield* seed.manualExpense({
                accountId: account.id,
                amount: 100,
                categoryId: categories[0].id,
                ...(merchant ? { title: 'Cafe' } : { comment: 'Cafe' }),
                operatedAt: new Date('2026-01-04T09:00:00Z')
            });
            const tag = yield* seed.tag('Lunch');
            yield* seed.transactionTag(target.id, tag.id);
            yield* flags.markForEmbeddingByIds([other.id]);
            for (let batch = 0; batch < 4; batch += 1) {
                yield* Effect.all(yield* index.next(1));
                yield* index.flush;
            }
            yield* expectIndexed('Cafe', tag.id);
        }).pipe(Effect.provide(layer))
    );

    it.effect(`${kind} retries failed tag replacement after startup even with existing vectors`, () =>
        Effect.gen(function* () {
            const { target, flags, index } = yield* seedTarget;
            yield* Effect.all(yield* index.next(3));
            yield* index.flush;
            const tag = yield* seed.tag('Lunch');
            yield* seed.transactionTag(target.id, tag.id);
            yield* flags.markForEmbeddingByIds([target.id]);
            yield* Effect.all(yield* index.next(3));
            yield* testDb.$client.unsafe(
                `CREATE TRIGGER fail_tags BEFORE INSERT ON ${kind}_embedding_tags BEGIN SELECT RAISE(ABORT, 'busy'); END`
            );
            expect(yield* Effect.isFailure(index.flush)).toBe(true);
            yield* testDb.$client.unsafe('DROP TRIGGER fail_tags');
            yield* flags.clearStaleFlags;
            expect(yield* flags.countPending).toBe(1);
            yield* Effect.all(yield* index.next(3));
            yield* index.flush;
            yield* expectIndexed('Cafe', tag.id);
        }).pipe(Effect.provide(layer))
    );

    it.effect(`${kind} rejects outdated text and uses the current tag at settlement`, () =>
        Effect.gen(function* () {
            const { target, flags, index } = yield* seedTarget;
            const first = yield* seed.tag('Lunch');
            const second = yield* seed.tag('Dinner');
            yield* seed.transactionTag(target.id, first.id);
            const stale = yield* index.next(3);
            yield* testDb
                .update(TransactionEntityTable)
                .set(merchant ? { title: 'Bistro' } : { comment: 'Bistro' })
                .where(eq(TransactionEntityTable.id, target.id));
            yield* Effect.all(stale);
            yield* index.flush;
            expect(yield* flags.countPending).toBe(1);
            expect(yield* learned).toEqual([]);
            const current = yield* index.next(3);
            yield* testDb
                .update(TransactionTagsEntityTable)
                .set({ tagId: second.id })
                .where(eq(TransactionTagsEntityTable.transactionId, target.id));
            yield* Effect.all(current);
            yield* index.flush;
            yield* expectIndexed('Bistro', second.id);
        }).pipe(Effect.provide(layer))
    );
}
