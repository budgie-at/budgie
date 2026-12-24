import {
    CategorizeInboxLabelKindEnum,
    CategorizeInboxService,
    CommentEmbeddingRepository,
    EmbeddingIndexService,
    EmbeddingInvoker,
    EmbeddingService,
    EmbeddingSuggestionService,
    MerchantEmbeddingRepository,
    TransactionCategorizeInboxRepository,
    TransactionEmbeddingRepository,
    categorizeInboxEngineService
} from '@budgie/categorization';
import {
    CategoryEntityTable,
    CategorySourceEnum,
    DEFAULT_TRANSACTION_FILTER,
    MerchantEmbeddingEntityTable,
    TagEntityTable,
    TagRepository,
    TransactionTagsEntityTable,
    TransactionEntityTable,
    TransactionEntryEntityTable,
    TransactionRepository,
    UserIconNameEnum
} from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import { eq, sql } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined } from '@rnw-community/shared';

import { EMBEDDING_DIMENSIONS } from '../src/embedding/constant/embedding.constant';

import { TestLayer, testDb, testSeedService } from './harness/test-context';

interface FakeDocumentInterface {
    readonly vector: readonly number[];
    readonly categoryId: number;
}

const seedCategory = (title: string) =>
    Effect.map(
        testDb
            .insert(CategoryEntityTable)
            .values({ title, titleEn: title, icon: UserIconNameEnum.Wallet, isSystemCategory: false })
            .returning(),
        ([category]) => category
    );

const seedExpense = Effect.fnUntraced(function* (accountId: number, externalId: string, title: string, categoryId: number | null) {
    const transaction = yield* testSeedService.bankPairExpense(
        { externalId, operatedAt: new Date('2026-01-03T09:00:00Z') },
        { accountId, amount: 1_000 }
    );

    yield* testSeedService.updateTransaction(transaction.id, { title });

    if (isDefined(categoryId)) {
        yield* testDb
            .update(TransactionEntryEntityTable)
            .set({ categoryId, categorySource: CategorySourceEnum.USER })
            .where(eq(TransactionEntryEntityTable.transactionId, transaction.id));
    }

    return transaction;
});

const seedTag = (title: string) =>
    Effect.map(testDb.insert(TagEntityTable).values({ title, titleSearch: title.toLowerCase() }).returning(), ([tag]) => tag);

const seedTaggedExpense = Effect.fnUntraced(function* (
    accountId: number,
    externalId: string,
    categoryId: number,
    tagIds: readonly number[]
) {
    const transaction = yield* seedExpense(accountId, externalId, 'Pet shop', categoryId);

    yield* testDb.insert(TransactionTagsEntityTable).values(tagIds.map(tagId => ({ transactionId: transaction.id, tagId })));

    return transaction;
});

const makeFakeEmbeddingLayer = (
    documents: readonly FakeDocumentInterface[],
    categoryTagScores: readonly { readonly tagId: number; readonly score: number }[] = []
) => {
    const merchantRepository = Layer.effect(
        MerchantEmbeddingRepository,
        Effect.map(MerchantEmbeddingRepository.make, repository => ({
            ...repository,
            findSimilarTags: (_query: Uint8Array, { categoryId }: { readonly categoryId: number | null }) =>
                Effect.succeed(isDefined(categoryId) ? categoryTagScores : []),
            findSimilarCategories: (query: Uint8Array, _vecLimit: number, distanceThreshold: number, categoryLimit: number) => {
                const target = new Float32Array(query.buffer, query.byteOffset, query.byteLength / Float32Array.BYTES_PER_ELEMENT);
                const scores = new Map<number, number>();

                documents.forEach(({ vector, categoryId }) => {
                    const distance = Math.hypot(...vector.map((value, index) => value - target[index]));

                    if (distance < distanceThreshold) {
                        scores.set(categoryId, (scores.get(categoryId) ?? 0) + 1 / (distance + 0.01));
                    }
                });

                return Effect.succeed(
                    [...scores]
                        .map(([categoryId, score]) => ({ categoryId, score }))
                        .sort((first, second) => second.score - first.score)
                        .slice(0, categoryLimit)
                );
            }
        }))
    );
    const commentRepository = Layer.effect(
        CommentEmbeddingRepository,
        Effect.map(CommentEmbeddingRepository.make, repository => ({
            ...repository,
            findSimilarCategories: () => Effect.succeed([]),
            findSimilarTags: () => Effect.succeed([])
        }))
    );

    return Layer.mergeAll(merchantRepository, commentRepository, Layer.succeed(EmbeddingInvoker, { embed: () => Effect.succeed([1, 0]) }));
};

const makeSuggestionLayer = (
    documents: readonly FakeDocumentInterface[],
    categoryTagScores: readonly { readonly tagId: number; readonly score: number }[] = []
) =>
    Layer.effect(EmbeddingSuggestionService, EmbeddingSuggestionService.make).pipe(
        Layer.provide(EmbeddingService.layer),
        Layer.provide([makeFakeEmbeddingLayer(documents, categoryTagScores), TransactionRepository.layer, TagRepository.layer])
    );

const autoCategorize = Effect.fnUntraced(function* (documents: readonly FakeDocumentInterface[]) {
    const account = yield* testSeedService.account();
    const transaction = yield* seedExpense(account.id, 'imported', 'Blue Bottle', null);

    yield* testDb.update(TransactionEntityTable).set({ needsEmbedding: true }).where(eq(TransactionEntityTable.id, transaction.id));
    yield* Effect.flatMap(EmbeddingIndexService, embeddingIndexService =>
        Effect.flatMap(embeddingIndexService.merchant.next(10), rows => Effect.all(rows))
    ).pipe(
        Effect.provide(
            Layer.effect(EmbeddingIndexService, EmbeddingIndexService.make).pipe(
                Layer.provide([makeSuggestionLayer(documents), EmbeddingService.layer]),
                Layer.provide([
                    makeFakeEmbeddingLayer(documents),
                    TransactionEmbeddingRepository.layer,
                    TransactionCategorizeInboxRepository.layer
                ])
            )
        )
    );

    const [stored] = yield* testDb.select().from(TransactionEntityTable).where(eq(TransactionEntityTable.id, transaction.id));
    const entries = yield* testDb
        .select()
        .from(TransactionEntryEntityTable)
        .where(eq(TransactionEntryEntityTable.transactionId, transaction.id));

    return { needsEmbedding: stored.needsEmbedding, entries };
});

describe('categorization/suggestion', () => {
    it.effect('suggests the category a merchant was categorized with twice before', () =>
        Effect.gen(function* () {
            const inboxRepository = yield* TransactionCategorizeInboxRepository;
            const account = yield* testSeedService.account();
            const coffee = yield* seedCategory('Coffee');

            yield* seedExpense(account.id, 'history-1', 'Blue Bottle', coffee.id);
            yield* seedExpense(account.id, 'history-2', 'Blue Bottle', coffee.id);
            yield* seedExpense(account.id, 'pending', 'Blue Bottle', null);

            const evidence = yield* inboxRepository.findCategoryEvidence;
            const rows = yield* inboxRepository.findUncategorizedRows(DEFAULT_TRANSACTION_FILTER);
            const [cluster] = categorizeInboxEngineService.buildClusters(
                rows,
                categorizeInboxEngineService.buildContext(evidence, account.instrumentId, CategorizeInboxLabelKindEnum.CATEGORY),
                new Date('2026-11-07T12:00:00Z')
            );

            expect(cluster.candidateLabelIds).toEqual([coffee.id]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('suggests the category of the nearest embedded neighbour', () =>
        Effect.gen(function* () {
            const coffee = yield* seedCategory('Coffee');
            const groceries = yield* seedCategory('Groceries');
            const suggestions = yield* Effect.flatMap(EmbeddingSuggestionService, embeddingSuggestionService =>
                embeddingSuggestionService.suggestCategories([coffee, groceries], 'Blue Bottle', null, '', '', null)
            ).pipe(
                Effect.provide(
                    makeSuggestionLayer([
                        { vector: [1, 0], categoryId: coffee.id },
                        { vector: [0, 1], categoryId: groceries.id }
                    ])
                )
            );

            expect(suggestions.map(category => category.id)).toEqual([coffee.id]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('suggests the tags most used with the category without embeddings', () =>
        Effect.gen(function* () {
            const account = yield* testSeedService.account();
            const grooming = yield* seedCategory('Grooming');
            const dog = yield* seedTag('Dog');
            const cat = yield* seedTag('Cat');
            const once = yield* seedTag('Once');
            const deleted = yield* seedTag('Deleted');

            yield* seedTaggedExpense(account.id, 'tag-1', grooming.id, [dog.id, deleted.id]);
            yield* seedTaggedExpense(account.id, 'tag-2', grooming.id, [dog.id, cat.id, deleted.id]);
            yield* seedTaggedExpense(account.id, 'tag-3', grooming.id, [dog.id, cat.id, once.id]);
            yield* testDb.update(TagEntityTable).set({ deletedAt: new Date() }).where(eq(TagEntityTable.id, deleted.id));

            const usage = yield* Effect.flatMap(TagRepository, tagRepository => tagRepository.findCategoryTagUsage(grooming.id, 3));
            const suggestions = yield* Effect.flatMap(EmbeddingSuggestionService, embeddingSuggestionService =>
                embeddingSuggestionService.suggestTags([dog, cat, once, deleted], grooming.id, '', null, '', '')
            ).pipe(Effect.provide(makeSuggestionLayer([])));

            expect(usage.map(row => [row.id, row.count])).toEqual([
                [dog.id, 3],
                [cat.id, 2]
            ]);
            expect(suggestions.map(tag => tag.id)).toEqual([dog.id, cat.id]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('category usage reorders close embedding tag matches', () =>
        Effect.gen(function* () {
            const account = yield* testSeedService.account();
            const grooming = yield* seedCategory('Grooming');
            const dog = yield* seedTag('Dog');
            const walk = yield* seedTag('Walk');

            yield* seedTaggedExpense(account.id, 'usage-1', grooming.id, [dog.id]);
            yield* seedTaggedExpense(account.id, 'usage-2', grooming.id, [dog.id]);

            const suggestions = yield* Effect.flatMap(EmbeddingSuggestionService, embeddingSuggestionService =>
                embeddingSuggestionService.suggestTags([dog, walk], grooming.id, 'Pet shop', null, '', '')
            ).pipe(
                Effect.provide(
                    makeSuggestionLayer(
                        [],
                        [
                            { tagId: walk.id, score: 1_000 },
                            { tagId: dog.id, score: 800 }
                        ]
                    )
                )
            );

            expect(suggestions.map(tag => tag.id)).toEqual([dog.id, walk.id]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('a category correction forgets the merchant embedding of the previous category', () =>
        Effect.gen(function* () {
            const merchantEmbeddingRepository = yield* MerchantEmbeddingRepository;
            const account = yield* testSeedService.account();
            const coffee = yield* seedCategory('Coffee');
            const groceries = yield* seedCategory('Groceries');
            const transaction = yield* seedExpense(account.id, 'corrected', 'Blue Bottle', coffee.id);

            yield* testDb.run(sql`CREATE TABLE IF NOT EXISTS merchant_embedding_vec (rowid INTEGER PRIMARY KEY, embedding BLOB)`);
            yield* testDb.insert(MerchantEmbeddingEntityTable).values(
                [coffee.id, groceries.id].map(categoryId => ({
                    title: 'Blue Bottle',
                    mccDescription: '',
                    categoryId,
                    comment: ''
                }))
            );
            yield* merchantEmbeddingRepository.deleteStaleCategories(transaction.id, [groceries.id, coffee.id]);

            const embeddings = yield* testDb.select().from(MerchantEmbeddingEntityTable);

            expect(embeddings.map(embedding => embedding.categoryId)).toEqual([coffee.id]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('upserting a merchant embedding stores the vector only in the vec table', () =>
        Effect.gen(function* () {
            const merchantEmbeddingRepository = yield* MerchantEmbeddingRepository;
            const coffee = yield* seedCategory('Coffee');
            const embedding = new Uint8Array(new Float32Array(EMBEDDING_DIMENSIONS).fill(0.5).buffer);
            const params = {
                title: 'Blue Bottle',
                mccDescription: '',
                categoryId: coffee.id,
                comment: '',
                embedding,
                dimensions: EMBEDDING_DIMENSIONS
            };

            yield* testDb.run(sql`CREATE TABLE IF NOT EXISTS merchant_embedding_vec (rowid INTEGER PRIMARY KEY, embedding BLOB)`);
            const firstId = yield* merchantEmbeddingRepository.upsert(params);
            const secondId = yield* merchantEmbeddingRepository.upsert(params);
            const vectorRows = yield* testDb.$client.unsafe<{ rowid: number }>('SELECT rowid FROM merchant_embedding_vec');

            expect(secondId).toBe(firstId);
            expect(vectorRows.map(row => row.rowid)).toEqual([firstId]);
            expect(yield* merchantEmbeddingRepository.upsert({ ...params, dimensions: 1 })).toBeNull();
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('auto-applies a confident neighbour category to an uncategorized import', () =>
        Effect.gen(function* () {
            const coffee = yield* seedCategory('Coffee');
            const { needsEmbedding, entries } = yield* autoCategorize([{ vector: [1, 0], categoryId: coffee.id }]);

            expect(needsEmbedding).toBe(true);
            expect(entries.some(entry => entry.categoryId === coffee.id && entry.categorySource === CategorySourceEnum.AI)).toBe(true);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('leaves an ambiguous import uncategorized and stops retrying it', () =>
        Effect.gen(function* () {
            const coffee = yield* seedCategory('Coffee');
            const groceries = yield* seedCategory('Groceries');
            const { needsEmbedding, entries } = yield* autoCategorize([
                { vector: [1, 0], categoryId: coffee.id },
                { vector: [1, 0], categoryId: groceries.id }
            ]);

            expect(needsEmbedding).toBe(false);
            expect(entries.every(entry => !isDefined(entry.categoryId))).toBe(true);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('accepting a cluster writes an inbox category to every row', () =>
        Effect.gen(function* () {
            const inboxRepository = yield* TransactionCategorizeInboxRepository;
            const categorizeInboxService = yield* CategorizeInboxService;
            const account = yield* testSeedService.account();
            const groceries = yield* seedCategory('Groceries');

            yield* seedExpense(account.id, 'cluster-1', 'Corner Shop', null);
            yield* seedExpense(account.id, 'cluster-2', 'Corner Shop', null);
            yield* seedExpense(account.id, 'cluster-3', 'Corner Shop', null);

            const rows = yield* inboxRepository.findUncategorizedRows(DEFAULT_TRANSACTION_FILTER);
            const [cluster] = categorizeInboxEngineService.buildClusters(
                rows,
                categorizeInboxEngineService.buildContext([], account.instrumentId, CategorizeInboxLabelKindEnum.CATEGORY),
                new Date('2026-11-07T12:00:00Z')
            );

            yield* categorizeInboxService.assign(CategorizeInboxLabelKindEnum.CATEGORY, [
                {
                    key: cluster.key,
                    displayTitle: cluster.displayTitle,
                    labelId: groceries.id,
                    rows: cluster.rows,
                    ruleConditionValue: cluster.ruleConditionValue
                }
            ]);

            const entries = yield* testDb.select().from(TransactionEntryEntityTable);

            expect(cluster.rows).toHaveLength(3);
            expect(
                entries.filter(entry => entry.categoryId === groceries.id && entry.categorySource === CategorySourceEnum.INBOX)
            ).toHaveLength(3);
        }).pipe(Effect.provide(TestLayer))
    );
});
