import { CategorySourceEnum, Db } from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined, isEmptyArray } from '@rnw-community/shared';

import { TransactionCategorizeInboxRepository } from '../../inbox/repository/transaction-categorize-inbox.repository';
import { EmbeddingSuggestionService } from '../../suggestion/service/embedding-suggestion.service';
import {
    EMBEDDING_AUTO_APPLY_DISTANCE_THRESHOLD,
    EMBEDDING_AUTO_APPLY_MIN_CONFIDENCE,
    EMBEDDING_DOCUMENT_PREFIX,
    EMBEDDING_QUERY_PREFIX
} from '../constant/embedding.constant';
import { CommentEmbeddingRepository } from '../repository/comment-embedding.repository';
import { MerchantEmbeddingRepository } from '../repository/merchant-embedding.repository';
import { TransactionEmbeddingRepository } from '../repository/transaction-embedding.repository';
import { buildCommentContext } from '../utils/build-comment-context.util';
import { buildMerchantContext } from '../utils/build-merchant-context.util';
import { buildTransactionContext } from '../utils/build-transaction-context.util';
import { serializeEmbedding } from '../utils/serialize-embedding.util';

import { EmbeddingService } from './embedding.service';

import type { AutoCategoryCandidateInterface } from '../interface/auto-category-candidate.interface';
import type { EmbeddingIndexSourceInterface } from '../interface/embedding-index-source.interface';
import type { EmbeddingPendingContextBaseInterface } from '../interface/embedding-pending-context-base.interface';
import type { DbError } from '@budgie/contracts';

export class EmbeddingIndexService extends Context.Service<EmbeddingIndexService>()('@budgie/categorization/EmbeddingIndexService', {
    make: Effect.gen(function* () {
        const merchantEmbeddingRepository = yield* MerchantEmbeddingRepository;
        const commentEmbeddingRepository = yield* CommentEmbeddingRepository;
        const transactionEmbeddingRepository = yield* TransactionEmbeddingRepository;
        const transactionCategorizeInboxRepository = yield* TransactionCategorizeInboxRepository;
        const embeddingService = yield* EmbeddingService;
        const embeddingSuggestionService = yield* EmbeddingSuggestionService;

        const predictCategory = Effect.fnUntraced(function* (embedding: Uint8Array) {
            const scores = yield* embeddingSuggestionService.scoreCategories(embedding, EMBEDDING_AUTO_APPLY_DISTANCE_THRESHOLD);

            const [best] = [...scores].sort(([, first], [, second]) => second - first);
            const total = [...scores.values()].reduce((sum, score) => sum + score, 0);

            return isDefined(best) && best[1] / total >= EMBEDDING_AUTO_APPLY_MIN_CONFIDENCE ? best[0] : null;
        });

        const autoCategorize = Effect.fnUntraced(function* (transaction: AutoCategoryCandidateInterface) {
            const queryEmbedding = yield* embeddingService.generateEmbedding(
                `${EMBEDDING_QUERY_PREFIX}${buildTransactionContext(transaction.title, transaction.mccDescription, transaction.comment)}`
            );
            const categoryId = isDefined(queryEmbedding) ? yield* predictCategory(serializeEmbedding(queryEmbedding)) : null;

            if (isDefined(categoryId)) {
                yield* transactionCategorizeInboxRepository.updateUncategorizedCategoryByTransactionIds(
                    [transaction.transactionId],
                    categoryId,
                    CategorySourceEnum.AI
                );

                return;
            }

            yield* transactionEmbeddingRepository.clearNeedsEmbedding([transaction.transactionId]);
        });

        const makeIndex = <TContext extends EmbeddingPendingContextBaseInterface>(
            source: EmbeddingIndexSourceInterface<TContext>,
            replaceTagsBatch: (entries: readonly (readonly [number, readonly number[]])[]) => Effect.Effect<void, DbError, Db>
        ) => {
            const embeddedContexts: (readonly [TContext, Float32Array | null])[] = [];

            const indexContext = Effect.fnUntraced(function* (context: TContext) {
                const vector = isDefined(context.existingEmbeddingId)
                    ? null
                    : yield* embeddingService.generateEmbedding(`${EMBEDDING_DOCUMENT_PREFIX}${source.buildPrompt(context)}`);

                if (isDefined(context.existingEmbeddingId) || isDefined(vector)) {
                    embeddedContexts.push([context, vector]);
                }
            });

            const settle = Effect.fnUntraced(function* (batch: typeof embeddedContexts) {
                const ids = [...new Set(batch.flatMap(([context]) => context.transactionIds))];
                const vectors = new Map(batch.map(([context, vector]) => [source.key(context), vector]));
                const selected = yield* source.fetchPending(batch.length, ids);
                const hasUnselectedSibling = selected.some(
                    context => isDefined(context.existingEmbeddingId) && !vectors.has(source.key(context))
                );
                const current = hasUnselectedSibling ? yield* source.fetchPending(batch.length, ids, true) : selected;
                const incomplete = new Set<number>();
                const completed: (readonly [number, TContext])[] = [];

                for (const context of current) {
                    const vector = vectors.get(source.key(context));
                    const embeddingId =
                        context.existingEmbeddingId ??
                        (isDefined(vector) ? yield* source.upsert(context, serializeEmbedding(vector), vector.length) : null);

                    if (isDefined(embeddingId)) {
                        completed.push([embeddingId, context]);
                    } else {
                        context.transactionIds.forEach(id => incomplete.add(id));
                    }
                }

                const settled = completed.filter(([, context]) => !context.transactionIds.some(id => incomplete.has(id)));
                yield* replaceTagsBatch(settled.map(([embeddingId, context]) => [embeddingId, context.tagIds] as const));
                yield* transactionEmbeddingRepository.clearNeedsEmbedding(settled.flatMap(([, context]) => context.transactionIds));
            });

            return {
                countPending: source.countPending,
                next: (limit: number) => Effect.map(source.fetchPending(limit), contexts => contexts.map(indexContext)),
                flush: Effect.suspend(() => {
                    const batch = embeddedContexts.splice(0);

                    return isEmptyArray(batch) ? Effect.void : Db.transaction(settle(batch));
                })
            };
        };

        const merchant = makeIndex(
            {
                fetchPending: merchantEmbeddingRepository.findPendingMerchantContexts,
                countPending: merchantEmbeddingRepository.countPendingMerchantContexts,
                buildPrompt: context => buildMerchantContext(context.title, context.mccDescription),
                upsert: (context, embedding, dimensions) =>
                    merchantEmbeddingRepository.upsert({
                        title: context.title,
                        mccDescription: context.mccDescription,
                        categoryId: context.categoryId,
                        comment: context.comment,
                        embedding,
                        dimensions
                    }),
                key: context => JSON.stringify([context.title, context.mccDescription, context.categoryId])
            },
            entries => merchantEmbeddingRepository.replaceTagsBatch(entries)
        );

        const comment = makeIndex(
            {
                fetchPending: commentEmbeddingRepository.findPendingCommentContexts,
                countPending: commentEmbeddingRepository.countPendingCommentContexts,
                buildPrompt: context => buildCommentContext(context.comment),
                upsert: (context, embedding, dimensions) =>
                    commentEmbeddingRepository.upsert({
                        comment: context.comment,
                        categoryId: context.categoryId,
                        embedding,
                        dimensions
                    }),
                key: context => JSON.stringify([context.comment, context.categoryId])
            },
            entries => commentEmbeddingRepository.replaceTagsBatch(entries)
        );

        return {
            merchant: {
                ...merchant,
                countPending: Effect.flatMap(transactionEmbeddingRepository.hasAnyPendingEmbedding, hasAny =>
                    hasAny
                        ? Effect.zipWith(
                              merchant.countPending,
                              transactionEmbeddingRepository.countAwaitingAutoCategory,
                              (contexts, transactions) => contexts + transactions
                          )
                        : Effect.succeed(0)
                ),
                next: (limit: number) =>
                    Effect.zipWith(
                        transactionEmbeddingRepository.findAwaitingAutoCategory(limit),
                        merchant.next(limit),
                        (transactions, contexts) => [...transactions.map(autoCategorize), ...contexts]
                    )
            },
            comment: {
                ...comment,
                countPending: Effect.flatMap(transactionEmbeddingRepository.hasAnyPendingEmbedding, hasAny =>
                    hasAny ? comment.countPending : Effect.succeed(0)
                )
            },
            clearStaleFlags: transactionEmbeddingRepository.clearStaleFlags,
            learnCorrection: Effect.fn('EmbeddingIndexService.learnCorrection')(
                function* (transactionId: number, previousCategoryIds: number[]) {
                    yield* merchantEmbeddingRepository.deleteStaleCategories(transactionId, previousCategoryIds);
                    yield* commentEmbeddingRepository.deleteStaleCategories(transactionId, previousCategoryIds);
                    yield* transactionEmbeddingRepository.markForEmbeddingByIds([transactionId]);
                },
                effect => Db.transaction(effect)
            )
        };
    })
}) {
    static readonly layer = Layer.effect(EmbeddingIndexService, EmbeddingIndexService.make).pipe(
        Layer.provide([
            MerchantEmbeddingRepository.layer,
            CommentEmbeddingRepository.layer,
            TransactionEmbeddingRepository.layer,
            TransactionCategorizeInboxRepository.layer,
            EmbeddingService.layer,
            EmbeddingSuggestionService.layer
        ])
    );
}
