import { CommentEmbeddingRepository, MerchantEmbeddingRepository } from '@budgie/categorization';
import { TransactionEntityTable } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { explainQueryPlan, seed, testDb, TestLayer } from '../../harness';

const LATEST = new Date(2026, 2, 10, 12);
const EARLIER = new Date(2026, 2, 9, 12);

const EmbeddingLayer = Layer.mergeAll(MerchantEmbeddingRepository.layer, CommentEmbeddingRepository.layer, TestLayer);

const clearStatistics = testDb.$client
    .unsafe('DELETE FROM sqlite_stat1')
    .pipe(Effect.andThen(testDb.$client.unsafe('ANALYZE sqlite_schema')));

const explainPendingQueries = Effect.gen(function* () {
    const merchantEmbeddingRepository = yield* MerchantEmbeddingRepository;
    const commentEmbeddingRepository = yield* CommentEmbeddingRepository;

    return yield* Effect.forEach(
        [
            explainQueryPlan(merchantEmbeddingRepository.findPendingMerchantContexts(5)),
            explainQueryPlan(merchantEmbeddingRepository.countPendingMerchantContexts),
            explainQueryPlan(commentEmbeddingRepository.findPendingCommentContexts(5)),
            explainQueryPlan(commentEmbeddingRepository.countPendingCommentContexts)
        ],
        plan => Effect.map(plan, details => details.filter(detail => / (?:t|te) USING /u.test(detail)))
    );
});

const EXPECTED_PLANS = ['merchant', 'merchant', 'comment', 'comment'].map(kind => [
    `SCAN t USING INDEX transactions_pending_${kind}_idx`,
    'SEARCH te USING INDEX transaction_entries_transaction_idx (transaction_id=?)'
]);

const seedPending = Effect.fnUntraced(function* (input: Omit<Parameters<typeof seed.manualExpense>[0], 'accountId' | 'amount'>) {
    const account = yield* seed.account({});
    const transaction = yield* seed.manualExpense({ ...input, accountId: account.id, amount: 1 });

    yield* testDb.update(TransactionEntityTable).set({ needsEmbedding: true }).where(eq(TransactionEntityTable.id, transaction.id));

    return transaction;
});

describe('embedding/pending-embedding-contexts', () => {
    it.effect('reads only pending rows and their own entries under the shipped planner statistics', () =>
        Effect.gen(function* () {
            expect(yield* explainPendingQueries).toEqual(EXPECTED_PLANS);
        }).pipe(Effect.provide(EmbeddingLayer))
    );

    it.effect('reads only pending rows and their own entries without planner statistics', () =>
        Effect.gen(function* () {
            yield* clearStatistics;

            expect(yield* explainPendingQueries).toEqual(EXPECTED_PLANS);
        }).pipe(Effect.provide(EmbeddingLayer))
    );

    it.effect('groups pending transactions by text and category, newest first, and counts each group once', () =>
        Effect.gen(function* () {
            const merchantEmbeddingRepository = yield* MerchantEmbeddingRepository;
            const commentEmbeddingRepository = yield* CommentEmbeddingRepository;
            const food = yield* seed.category('Food');
            const travel = yield* seed.category('Travel');
            const tags = yield* Effect.forEach(['first', 'second'], title => seed.tag(title));

            const older = yield* seedPending({ title: 'Cafe', operatedAt: EARLIER, categoryId: food.id });
            const newer = yield* seedPending({ title: 'Cafe', operatedAt: LATEST, categoryId: food.id });
            const split = yield* seedPending({
                title: 'Airline',
                operatedAt: EARLIER,
                entries: [
                    { amount: 1, categoryId: food.id },
                    { amount: 1, categoryId: travel.id }
                ]
            });
            const note = yield* seedPending({ comment: 'Note', operatedAt: LATEST, categoryId: travel.id });
            const deleted = yield* seedPending({ title: 'Deleted', operatedAt: LATEST, categoryId: food.id });
            yield* seedPending({ title: 'Uncategorized', operatedAt: LATEST });
            yield* seedPending({ operatedAt: LATEST, categoryId: food.id });
            yield* Effect.forEach(tags, tag => seed.transactionTag(newer.id, tag.id));
            yield* testDb.update(TransactionEntityTable).set({ deletedAt: LATEST }).where(eq(TransactionEntityTable.id, deleted.id));

            const merchants = yield* merchantEmbeddingRepository.findPendingMerchantContexts(10);
            const comments = yield* commentEmbeddingRepository.findPendingCommentContexts(10);

            expect(
                merchants.map(context => [
                    context.title,
                    context.categoryId,
                    context.transactionIds.toSorted((first, second) => first - second)
                ])
            ).toEqual([
                ['Cafe', food.id, [older.id, newer.id]],
                ['Airline', food.id, [split.id]],
                ['Airline', travel.id, [split.id]]
            ]);
            expect(new Set(merchants[0].tagIds)).toEqual(new Set(tags.map(tag => tag.id)));
            expect(comments.map(context => [context.comment, context.categoryId, context.transactionIds])).toEqual([
                ['Note', travel.id, [note.id]]
            ]);
            expect(yield* merchantEmbeddingRepository.countPendingMerchantContexts).toBe(3);
            expect(yield* commentEmbeddingRepository.countPendingCommentContexts).toBe(1);
        }).pipe(Effect.provide(EmbeddingLayer))
    );
});
