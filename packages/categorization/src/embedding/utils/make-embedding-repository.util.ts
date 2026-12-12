import { transactionFilters, Db, MccCategoryEntityTable, TransactionEntityTable, TransactionEntryEntityTable } from '@budgie/contracts';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';

import { isEmptyArray, isNotEmptyArray } from '@rnw-community/shared';

import { EMBEDDING_DIMENSIONS } from '../constant/embedding.constant';

import { convertEmbeddingToJson } from './convert-embedding-to-json.util';

import type { CategoryScoreResultInterface } from '../interface/category-score-result.interface';
import type { EmbeddingQueryConfigInterface } from '../interface/embedding-query-config.interface';
import type { SimilarTagsParamsInterface } from '../interface/similar-tags-params.interface';
import type { TagScoreResultInterface } from '../interface/tag-score-result.interface';

const DELETE_CHUNK_SIZE = 500;
const INSERT_CHUNK_SIZE = 450;

const collectUniqueTagRows = (
    entries: readonly (readonly [number, readonly number[]])[],
    createTagRow: (embeddingId: number, tagId: number) => Record<string, number>
): Record<string, number>[] => {
    const seenPairs = new Set<string>();
    const tagRows: Record<string, number>[] = [];

    for (const [embeddingId, tagIds] of entries) {
        for (const tagId of tagIds) {
            const pairKey = `${embeddingId}:${tagId}`;
            if (!seenPairs.has(pairKey)) {
                seenPairs.add(pairKey);
                tagRows.push(createTagRow(embeddingId, tagId));
            }
        }
    }

    return tagRows;
};

const replaceEmbeddingTagsBatch = Effect.fn('EmbeddingRepository.replaceTagsBatch')(function* <TUpsert>(
    config: EmbeddingQueryConfigInterface<TUpsert>,
    entries: readonly (readonly [number, readonly number[]])[]
) {
    if (isEmptyArray(entries)) {
        return;
    }

    const latestTagIdsByEmbeddingId = new Map<number, readonly number[]>();
    for (const [embeddingId, tagIds] of entries) {
        latestTagIdsByEmbeddingId.set(embeddingId, tagIds);
    }
    const uniqueEmbeddingIds = [...latestTagIdsByEmbeddingId.keys()];
    const tagRows = collectUniqueTagRows([...latestTagIdsByEmbeddingId], config.createTagRow);

    for (const idChunk of Arr.chunksOf(uniqueEmbeddingIds, DELETE_CHUNK_SIZE)) {
        yield* Db.query(db => db.delete(config.tagTable).where(inArray(config.foreignKeyColumn, idChunk)));
    }

    for (const rowChunk of Arr.chunksOf(tagRows, INSERT_CHUNK_SIZE)) {
        yield* Db.query(db => db.insert(config.tagTable).values(rowChunk));
    }
});

const selectStaleIds = <TUpsert>(config: EmbeddingQueryConfigInterface<TUpsert>, transactionId: number, previousCategoryIds: number[]) =>
    Db.query(db =>
        db
            .select({ id: config.idColumn })
            .from(config.embeddingTable)
            .innerJoin(TransactionEntityTable, eq(TransactionEntityTable.id, transactionId))
            .innerJoin(
                TransactionEntryEntityTable,
                and(
                    eq(TransactionEntryEntityTable.transactionId, TransactionEntityTable.id),
                    transactionFilters.buildCategorizableEntryCondition()
                )
            )
            .leftJoin(MccCategoryEntityTable, eq(MccCategoryEntityTable.id, TransactionEntryEntityTable.mccCategoryId))
            .where(
                and(
                    config.transactionMatchCondition,
                    inArray(config.categoryColumn, previousCategoryIds),
                    sql`${config.categoryColumn} IS NOT ${TransactionEntryEntityTable.categoryId}`
                )
            )
    );

export const makeEmbeddingRepository = <TUpsert extends { readonly dimensions: number; readonly embedding: Uint8Array }>(
    config: EmbeddingQueryConfigInterface<TUpsert>
) => ({
    findSimilarTags: (queryEmbedding: Uint8Array, { vecLimit, distanceThreshold, categoryId, tagLimit }: SimilarTagsParamsInterface) =>
        Db.unsafeRead<TagScoreResultInterface>(config.similarTagsQuery, [
            convertEmbeddingToJson(queryEmbedding),
            vecLimit,
            distanceThreshold,
            categoryId,
            categoryId,
            tagLimit
        ]),
    findSimilarCategories: (queryEmbedding: Uint8Array, vecLimit: number, distanceThreshold: number, categoryLimit: number) =>
        Db.unsafeRead<CategoryScoreResultInterface>(config.similarCategoriesQuery, [
            convertEmbeddingToJson(queryEmbedding),
            vecLimit,
            distanceThreshold,
            categoryLimit
        ]),
    upsert: Effect.fn('EmbeddingRepository.upsert')(function* (params: TUpsert) {
        if (params.dimensions !== EMBEDDING_DIMENSIONS) {
            return null;
        }

        const row = yield* Db.transaction(
            Effect.gen(function* () {
                const [upserted] = yield* Db.query(db => config.upsertRow(db, params));

                yield* Db.query(db => db.$client.unsafe(`DELETE FROM ${config.vecTableName} WHERE rowid = ?`, [upserted.id]).raw);
                yield* Db.query(
                    db =>
                        db.$client.unsafe(`INSERT INTO ${config.vecTableName}(rowid, embedding) VALUES (?, ?)`, [
                            upserted.id,
                            convertEmbeddingToJson(params.embedding)
                        ]).raw
                );

                return upserted;
            })
        );

        return row.id;
    }),
    replaceTags: Effect.fn('EmbeddingRepository.replaceTags')(function* (embeddingId: number, tagIds: number[]) {
        yield* Db.query(db => db.delete(config.tagTable).where(eq(config.foreignKeyColumn, embeddingId)));

        if (isNotEmptyArray(tagIds)) {
            yield* Db.query(db => db.insert(config.tagTable).values(tagIds.map(tagId => config.createTagRow(embeddingId, tagId))));
        }
    }),
    replaceTagsBatch: (entries: readonly (readonly [number, readonly number[]])[]) => replaceEmbeddingTagsBatch(config, entries),
    deleteStaleCategories: Effect.fn('EmbeddingRepository.deleteStaleCategories')(function* (
        transactionId: number,
        previousCategoryIds: number[]
    ) {
        if (isEmptyArray(previousCategoryIds)) {
            return;
        }

        const ids = (yield* selectStaleIds(config, transactionId, previousCategoryIds)).map(row => row.id);

        if (isEmptyArray(ids)) {
            return;
        }

        yield* Db.query(db => db.delete(config.tagTable).where(inArray(config.foreignKeyColumn, ids)));
        yield* Db.query(db => db.delete(config.embeddingTable).where(inArray(config.idColumn, ids)));
        yield* Db.query(
            db => db.$client.unsafe(`DELETE FROM ${config.vecTableName} WHERE rowid IN (${ids.map(() => '?').join(', ')})`, ids).raw
        );
    }),
    countAll: Db.query(db =>
        db
            .select({ count: sql<number>`COUNT(*)` })
            .from(config.embeddingTable)
            .where(isNull(config.deletedAtColumn))
    ).pipe(Effect.map(([result]) => result.count)),
    truncate: Db.transaction(
        Effect.gen(function* () {
            yield* Db.query(db => db.delete(config.tagTable));
            yield* Db.query(db => db.delete(config.embeddingTable));
            yield* Db.query(db => db.$client.unsafe(`DELETE FROM ${config.vecTableName}`).raw);
        })
    )
});
