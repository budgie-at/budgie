import { TagRepository, TransactionRepository } from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined, isNotEmptyString, isPositiveNumber } from '@rnw-community/shared';

import {
    EMBEDDING_CATEGORY_SUGGESTION_LIMIT,
    EMBEDDING_COMMENT_SUGGESTION_LIMIT,
    EMBEDDING_QUERY_PREFIX,
    EMBEDDING_TAG_SUGGESTION_LIMIT,
    EMBEDDING_VEC_DISTANCE_THRESHOLD,
    EMBEDDING_CROSS_CATEGORY_TAG_DISTANCE_THRESHOLD,
    EMBEDDING_VEC_OVERSAMPLE_LIMIT,
    EMBEDDING_VEC_VOICE_DISTANCE_THRESHOLD
} from '../../embedding/constant/embedding.constant';
import { CommentEmbeddingRepository } from '../../embedding/repository/comment-embedding.repository';
import { MerchantEmbeddingRepository } from '../../embedding/repository/merchant-embedding.repository';
import { EmbeddingService } from '../../embedding/service/embedding.service';
import { buildTransactionContext } from '../../embedding/utils/build-transaction-context.util';
import { serializeEmbedding } from '../../embedding/utils/serialize-embedding.util';

import type { CategoryEntityInterface, TagEntityInterface } from '@budgie/contracts';

export class EmbeddingSuggestionService extends Context.Service<EmbeddingSuggestionService>()(
    '@budgie/categorization/EmbeddingSuggestionService',
    {
        make: Effect.gen(function* () {
            const merchantEmbeddingRepository = yield* MerchantEmbeddingRepository;
            const commentEmbeddingRepository = yield* CommentEmbeddingRepository;
            const transactionRepository = yield* TransactionRepository;
            const tagRepository = yield* TagRepository;
            const embeddingService = yield* EmbeddingService;

            const MCC_BLEND_WEIGHT = 7 / 10;
            const CATEGORY_TAG_BLEND_WEIGHT = 1 / 2;

            const addScores = (scores: Map<number, number>, entries: Iterable<readonly [number, number]>): Map<number, number> => {
                for (const [id, score] of entries) {
                    scores.set(id, (scores.get(id) ?? 0) + score);
                }

                return scores;
            };

            const rankIds = (scores: ReadonlyMap<number, number>, limit: number): number[] =>
                [...scores]
                    .sort(([, first], [, second]) => second - first)
                    .slice(0, limit)
                    .map(([id]) => id);

            const scoreCategories = Effect.fn('EmbeddingSuggestionService.scoreCategories')(function* (
                serializedEmbedding: Uint8Array,
                distanceThreshold: number
            ) {
                const neighbours = yield* Effect.all(
                    [
                        merchantEmbeddingRepository.findSimilarCategories(
                            serializedEmbedding,
                            EMBEDDING_VEC_OVERSAMPLE_LIMIT,
                            distanceThreshold,
                            EMBEDDING_CATEGORY_SUGGESTION_LIMIT
                        ),
                        commentEmbeddingRepository.findSimilarCategories(
                            serializedEmbedding,
                            EMBEDDING_VEC_OVERSAMPLE_LIMIT,
                            distanceThreshold,
                            EMBEDDING_CATEGORY_SUGGESTION_LIMIT
                        )
                    ],
                    { concurrency: 'unbounded' }
                );

                return addScores(
                    new Map<number, number>(),
                    neighbours.flat().map(row => [row.categoryId, row.score])
                );
            });

            const prepareSuggestion = Effect.fn('EmbeddingSuggestionService.prepareSuggestion')(function* (
                transactionTitle: string,
                mccDescription: string | null,
                comment: string,
                aiContext: string
            ) {
                const hasVoiceContext = isNotEmptyString(aiContext);
                const context = hasVoiceContext ? aiContext : buildTransactionContext(transactionTitle, mccDescription, comment);
                const queryEmbedding = yield* embeddingService.generateEmbedding(`${EMBEDDING_QUERY_PREFIX}${context}`);

                if (!isDefined(queryEmbedding) || !isPositiveNumber(queryEmbedding.length)) {
                    return null;
                }

                return {
                    serialized: serializeEmbedding(queryEmbedding),
                    distanceThreshold: hasVoiceContext ? EMBEDDING_VEC_VOICE_DISTANCE_THRESHOLD : EMBEDDING_VEC_DISTANCE_THRESHOLD
                };
            });

            // eslint-disable-next-line @typescript-eslint/max-params -- Existing public API intentionally keeps positional arguments
            const suggestCategories = Effect.fn('EmbeddingSuggestionService.suggestCategories')(function* (
                categories: CategoryEntityInterface[],
                transactionTitle: string,
                mccDescription: string | null,
                comment: string,
                aiContext: string,
                mccCategoryId: number | null = null
            ) {
                const resolved = yield* prepareSuggestion(transactionTitle, mccDescription, comment, aiContext);

                if (!isDefined(resolved)) {
                    return [];
                }

                const [scores, mccRows] = yield* Effect.all(
                    [
                        scoreCategories(resolved.serialized, resolved.distanceThreshold),
                        isDefined(mccCategoryId)
                            ? transactionRepository.findMccCategorySuggestions(mccCategoryId, EMBEDDING_CATEGORY_SUGGESTION_LIMIT)
                            : Effect.succeed([])
                    ],
                    { concurrency: 'unbounded' }
                );
                const mccMaxCount = Math.max(...mccRows.map(row => row.count));
                addScores(
                    scores,
                    mccRows.map(row => [row.categoryId, (row.count / mccMaxCount) * MCC_BLEND_WEIGHT])
                );

                return rankIds(scores, EMBEDDING_CATEGORY_SUGGESTION_LIMIT)
                    .map(categoryId => categories.find(category => category.id === categoryId))
                    .filter(isDefined);
            });

            // eslint-disable-next-line @typescript-eslint/max-params -- Existing public API intentionally keeps positional arguments
            const suggestTags = Effect.fn('EmbeddingSuggestionService.suggestTags')(function* (
                allTags: TagEntityInterface[],
                categoryId: number,
                transactionTitle: string,
                mccDescription: string | null,
                comment: string,
                aiContext: string
            ) {
                const resolved = yield* prepareSuggestion(transactionTitle, mccDescription, comment, aiContext);
                const usageRows = isPositiveNumber(categoryId)
                    ? yield* tagRepository.findCategoryTagUsage(categoryId, EMBEDDING_TAG_SUGGESTION_LIMIT)
                    : [];
                const usageTagIds = usageRows.map(row => row.id);
                const tagsById = new Map(allTags.map(tag => [tag.id, tag]));
                const toTags = (tagIds: number[]) =>
                    [...new Set(tagIds)]
                        .map(tagId => tagsById.get(tagId))
                        .filter(isDefined)
                        .slice(0, EMBEDDING_TAG_SUGGESTION_LIMIT);

                if (!isDefined(resolved)) {
                    return toTags(usageTagIds);
                }

                const findTagScores = (tagCategoryId: number | null, distanceThreshold: number) => {
                    const tagParams = {
                        vecLimit: EMBEDDING_VEC_OVERSAMPLE_LIMIT,
                        distanceThreshold,
                        categoryId: tagCategoryId,
                        tagLimit: EMBEDDING_TAG_SUGGESTION_LIMIT
                    };

                    return Effect.map(
                        Effect.all(
                            [
                                merchantEmbeddingRepository.findSimilarTags(resolved.serialized, tagParams),
                                commentEmbeddingRepository.findSimilarTags(resolved.serialized, tagParams)
                            ],
                            { concurrency: 'unbounded' }
                        ),
                        results =>
                            addScores(
                                new Map<number, number>(),
                                results.flat().map(row => [row.tagId, row.score])
                            )
                    );
                };
                const [categoryScores, nearScores] = yield* Effect.all([
                    findTagScores(categoryId, resolved.distanceThreshold),
                    findTagScores(null, EMBEDDING_CROSS_CATEGORY_TAG_DISTANCE_THRESHOLD)
                ]);
                const usageMaxCount = Math.max(...usageRows.map(row => row.count));
                const topCategoryScore = Math.max(0, ...categoryScores.values());
                const usageBoosts = usageRows
                    .filter(row => categoryScores.has(row.id))
                    .map((row): [number, number] => [row.id, (row.count / usageMaxCount) * CATEGORY_TAG_BLEND_WEIGHT * topCategoryScore]);

                return toTags([
                    ...rankIds(addScores(categoryScores, usageBoosts), EMBEDDING_TAG_SUGGESTION_LIMIT),
                    ...rankIds(nearScores, EMBEDDING_TAG_SUGGESTION_LIMIT),
                    ...usageTagIds
                ]);
            });

            // eslint-disable-next-line @typescript-eslint/max-params -- Existing public API intentionally keeps positional arguments
            const suggestComments = Effect.fn('EmbeddingSuggestionService.suggestComments')(function* (
                categoryId: number,
                transactionTitle: string,
                mccDescription: string | null,
                comment: string,
                aiContext: string
            ) {
                const resolved = yield* prepareSuggestion(transactionTitle, mccDescription, comment, aiContext);
                const commentResults = isDefined(resolved)
                    ? yield* merchantEmbeddingRepository.findSimilarComments(resolved.serialized, {
                          vecLimit: EMBEDDING_VEC_OVERSAMPLE_LIMIT,
                          distanceThreshold: resolved.distanceThreshold,
                          categoryId,
                          commentLimit: EMBEDDING_COMMENT_SUGGESTION_LIMIT
                      })
                    : [];

                return commentResults.map(row => row.comment).filter(isNotEmptyString);
            });

            return { scoreCategories, suggestCategories, suggestTags, suggestComments };
        })
    }
) {
    static readonly layer = Layer.effect(EmbeddingSuggestionService, EmbeddingSuggestionService.make).pipe(
        Layer.provide([
            MerchantEmbeddingRepository.layer,
            CommentEmbeddingRepository.layer,
            TransactionRepository.layer,
            TagRepository.layer,
            EmbeddingService.layer
        ])
    );
}
