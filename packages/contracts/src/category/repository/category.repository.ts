import {
    and,
    asc,
    count,
    countDistinct,
    eq,
    getTableColumns,
    inArray,
    isNotNull,
    isNull,
    like,
    max,
    not,
    notExists,
    notInArray,
    or,
    sql
} from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined, isEmptyArray, isNotEmptyString } from '@rnw-community/shared';

import { TRANSLATION_RESET } from '../../@generic/constant/translation-reset.constant';
import { LanguageEnum } from '../../@generic/enum/language.enum';
import { DbError } from '../../@generic/error/db.error';
import { transactionFilters } from '../../@generic/repository/base-transaction-filter.repository';
import { Db } from '../../@generic/service/db.service';
import { buildCategoryTranslationJoinCondition } from '../../@generic/utils/build-category-translation-join-condition.util';
import { makeTranslatableRepository } from '../../@generic/utils/make-translatable-repository.util';
import { DefaultCategoryTranslationEntityTable } from '../../category-translation/table/default-category-translation-entity.table';
import { PERSONAL_SYNC_ZONE } from '../../cloud-sync/constant/personal-sync-zone.constant';
import { deriveSeedSyncId } from '../../cloud-sync/utils/derive-seed-sync-id.util';
import { isOwnRow } from '../../cloud-sync/utils/is-own-row.util';
import { CommentEmbeddingEntityTable } from '../../comment-embedding/table/comment-embedding-entity.table';
import { MerchantEmbeddingEntityTable } from '../../merchant-embedding/table/merchant-embedding-entity.table';
import { TransactionEntryEntityTable } from '../../transaction-entry/table/transaction-entry-entity.table';
import { TransactionEntityTable } from '../../transaction/table/transaction-entity.table';
import { BORROWING_CATEGORY_SEED_KEY } from '../constant/borrowing-category-seed-key.constant';
import { LENDING_CATEGORY_SEED_KEY } from '../constant/lending-category-seed-key.constant';
import { CategoryCreateEntityInterface } from '../entity/category-create-entity.interface';
import { CategoryUpdateEntityInterface } from '../entity/category-update-entity.interface';
import { CategoryEntityTable } from '../table/category-entity.table';

import type { DB } from '../../@generic/type/db.type';

export class CategoryRepository extends Context.Service<CategoryRepository>()('@budgie/contracts/CategoryRepository', {
    make: Effect.sync(() => {
        const bulkCreate = (inputs: CategoryCreateEntityInterface[]) =>
            Db.query(db =>
                db
                    .insert(CategoryEntityTable)
                    .values(inputs.map(input => ({ ...input, titleSearch: input.title.toLowerCase() })))
                    .returning()
            );

        const deleteLearnedById = Effect.fn('CategoryRepository.deleteLearnedById')(function* (id: number) {
            yield* Db.query(db => db.delete(MerchantEmbeddingEntityTable).where(eq(MerchantEmbeddingEntityTable.categoryId, id)));
            yield* Db.query(db => db.delete(CommentEmbeddingEntityTable).where(eq(CommentEmbeddingEntityTable.categoryId, id)));
            yield* Db.query(db =>
                db.delete(DefaultCategoryTranslationEntityTable).where(eq(DefaultCategoryTranslationEntityTable.categoryId, id))
            );
        });

        const buildLocalizedCategoryBaseQuery = (db: DB, language: LanguageEnum) =>
            db
                .select({
                    ...getTableColumns(CategoryEntityTable),
                    title: sql<string>`COALESCE(${DefaultCategoryTranslationEntityTable.title}, ${CategoryEntityTable.title})`.as('title')
                })
                .from(CategoryEntityTable)
                .leftJoin(DefaultCategoryTranslationEntityTable, buildCategoryTranslationJoinCondition(language));

        const buildSearchPatterns = (search: string): string[] => {
            const lowerSearch = search.toLowerCase();
            const upperSearch = search.toUpperCase();
            const capitalizedSearch = `${lowerSearch.charAt(0).toUpperCase()}${lowerSearch.slice(1)}`;

            return [...new Set([search, lowerSearch, upperSearch, capitalizedSearch].map(value => `%${value}%`))];
        };

        return {
            ...makeTranslatableRepository(CategoryEntityTable),
            bulkCreate,
            create: Effect.fn('CategoryRepository.create')(function* (input: CategoryCreateEntityInterface) {
                const [category] = yield* bulkCreate([input]);

                return category;
            }),
            updateById: Effect.fn('CategoryRepository.updateById')(function* (id: number, input: CategoryUpdateEntityInterface) {
                const newTitle = input.title;
                const titleChanged = isDefined(newTitle);

                const [category] = yield* Db.query(db =>
                    db
                        .update(CategoryEntityTable)
                        .set({
                            ...input,
                            updatedAt: new Date(),
                            ...(titleChanged && { titleSearch: newTitle.toLowerCase() }),
                            ...(titleChanged && TRANSLATION_RESET)
                        })
                        .where(eq(CategoryEntityTable.id, id))
                        .returning()
                );

                return category;
            }),
            findActiveBySeedKey: (seedKey: string, syncZone: string) =>
                Db.query(db =>
                    db
                        .select()
                        .from(CategoryEntityTable)
                        .where(
                            and(
                                eq(CategoryEntityTable.syncZone, syncZone),
                                eq(CategoryEntityTable.syncId, deriveSeedSyncId(seedKey)),
                                isNull(CategoryEntityTable.deletedAt)
                            )
                        )
                        .limit(1)
                ).pipe(Effect.map(categories => categories.at(0))),
            deleteLearnedById,
            deleteById: Effect.fn('CategoryRepository.deleteById')(
                function* (id: number) {
                    yield* deleteLearnedById(id);
                    const deleted = yield* Db.query(db => {
                        const linkedEntries = db
                            .select({ id: TransactionEntryEntityTable.id })
                            .from(TransactionEntryEntityTable)
                            .where(eq(TransactionEntryEntityTable.categoryId, id));

                        return db
                            .delete(CategoryEntityTable)
                            .where(and(eq(CategoryEntityTable.id, id), isOwnRow(CategoryEntityTable), notExists(linkedEntries)))
                            .returning({ id: CategoryEntityTable.id });
                    });

                    if (isEmptyArray(deleted)) {
                        return yield* DbError.make({ cause: 'Category is missing or still in use' });
                    }
                },
                effect => Db.transaction(effect)
            ),
            countTransactionEntries: (categoryId: number) =>
                Db.query(db =>
                    db
                        .select({ count: count() })
                        .from(TransactionEntryEntityTable)
                        .where(eq(TransactionEntryEntityTable.categoryId, categoryId))
                ).pipe(Effect.map(([result]) => result.count)),
            findUsage: Db.query(db =>
                db
                    .select({
                        id: sql<number>`${TransactionEntryEntityTable.categoryId}`,
                        transactionCount: countDistinct(TransactionEntryEntityTable.transactionId),
                        lastUsedAt: max(TransactionEntityTable.operatedAt)
                    })
                    .from(TransactionEntryEntityTable)
                    .innerJoin(TransactionEntityTable, eq(TransactionEntityTable.id, TransactionEntryEntityTable.transactionId))
                    .where(
                        and(
                            isNotNull(TransactionEntryEntityTable.categoryId),
                            transactionFilters.buildPrimaryLedgerEntryCondition(),
                            transactionFilters.buildVisibleTransactionCondition()
                        )
                    )
                    .groupBy(TransactionEntryEntityTable.categoryId)
            ),
            reassignTransactionEntries: Effect.fn('CategoryRepository.reassignTransactionEntries')(function* (
                fromCategoryId: number,
                toCategoryId: number
            ) {
                const { id, syncZone, deletedAt } = CategoryEntityTable;
                const { categoryId, syncZone: entryZone } = TransactionEntryEntityTable;
                const categories = yield* Db.query(db =>
                    db
                        .select({ syncZone })
                        .from(CategoryEntityTable)
                        .where(and(inArray(id, [fromCategoryId, toCategoryId]), isOwnRow(CategoryEntityTable), isNull(deletedAt)))
                );

                if (categories.length !== 2 || categories[0].syncZone !== categories[1].syncZone) {
                    return yield* DbError.make({ cause: 'Merging requires two active categories in the same zone' });
                }

                return yield* Db.query(db =>
                    db
                        .update(TransactionEntryEntityTable)
                        .set({ categoryId: toCategoryId })
                        .where(and(eq(categoryId, fromCategoryId), eq(entryZone, categories[0].syncZone)))
                );
            }),
            truncateOwnCustom: Db.query(db =>
                db.delete(CategoryEntityTable).where(
                    and(
                        isOwnRow(CategoryEntityTable),
                        eq(CategoryEntityTable.isDefault, false),
                        notInArray(
                            CategoryEntityTable.syncId,
                            db
                                .select({ syncId: CategoryEntityTable.syncId })
                                .from(CategoryEntityTable)
                                .where(not(isOwnRow(CategoryEntityTable)))
                        ),
                        notExists(
                            db
                                .select({ id: TransactionEntryEntityTable.id })
                                .from(TransactionEntryEntityTable)
                                .where(
                                    and(
                                        eq(TransactionEntryEntityTable.categoryId, CategoryEntityTable.id),
                                        not(isOwnRow(TransactionEntryEntityTable))
                                    )
                                )
                        )
                    )
                )
            ),
            findAllNonSystemLocalized: (language: LanguageEnum, syncZone: string = PERSONAL_SYNC_ZONE) =>
                Db.query(db =>
                    buildLocalizedCategoryBaseQuery(db, language).where(
                        and(eq(CategoryEntityTable.isSystemCategory, false), eq(CategoryEntityTable.syncZone, syncZone))
                    )
                ),
            findBySearchQuery: (search: string, includeDefault: boolean, language: LanguageEnum, syncZone: string = PERSONAL_SYNC_ZONE) => {
                const trimmed = search.trim();
                const selectableFilter = or(
                    eq(CategoryEntityTable.isSystemCategory, false),
                    inArray(CategoryEntityTable.syncId, [
                        deriveSeedSyncId(LENDING_CATEGORY_SEED_KEY),
                        deriveSeedSyncId(BORROWING_CATEGORY_SEED_KEY)
                    ])
                );
                const zoneFilter = and(eq(CategoryEntityTable.syncZone, syncZone), selectableFilter);
                const baseFilter = includeDefault ? zoneFilter : and(eq(CategoryEntityTable.isDefault, false), zoneFilter);
                const pattern = `%${trimmed.toLowerCase()}%`;
                const searchFilter = isNotEmptyString(trimmed)
                    ? and(
                          or(
                              like(CategoryEntityTable.titleSearch, pattern),
                              like(sql<string>`LOWER(COALESCE(${CategoryEntityTable.titleEn}, ''))`, pattern),
                              like(sql<string>`LOWER(COALESCE(${CategoryEntityTable.titleTags}, ''))`, pattern),
                              ...buildSearchPatterns(trimmed).map(searchPattern =>
                                  like(DefaultCategoryTranslationEntityTable.title, searchPattern)
                              )
                          ),
                          baseFilter
                      )
                    : baseFilter;

                return Db.query(db => {
                    const entryCounts = db.$with('category_entry_counts').as(
                        db
                            .select({
                                categoryId: TransactionEntryEntityTable.categoryId,
                                entryCount: count(TransactionEntryEntityTable.id).as('entry_count')
                            })
                            .from(TransactionEntryEntityTable)
                            .where(and(isNull(TransactionEntryEntityTable.deletedAt), isNotNull(TransactionEntryEntityTable.categoryId)))
                            .groupBy(TransactionEntryEntityTable.categoryId)
                    );

                    return db
                        .with(entryCounts)
                        .select({
                            ...getTableColumns(CategoryEntityTable),
                            title: sql<string>`COALESCE(${DefaultCategoryTranslationEntityTable.title}, ${CategoryEntityTable.title})`
                        })
                        .from(CategoryEntityTable)
                        .leftJoin(DefaultCategoryTranslationEntityTable, buildCategoryTranslationJoinCondition(language))
                        .leftJoin(entryCounts, eq(CategoryEntityTable.id, entryCounts.categoryId))
                        .where(searchFilter)
                        .orderBy(sql`COALESCE(${entryCounts.entryCount}, 0) DESC`, asc(CategoryEntityTable.id));
                });
            },
            count: (includeDefault: boolean) =>
                Db.query(db =>
                    includeDefault
                        ? db.select({ count: count() }).from(CategoryEntityTable)
                        : db.select({ count: count() }).from(CategoryEntityTable).where(eq(CategoryEntityTable.isDefault, false))
                ),
            findById: (id: number, language: LanguageEnum) =>
                Db.query(db => buildLocalizedCategoryBaseQuery(db, language).where(eq(CategoryEntityTable.id, id)).limit(1)),
            findByIdsLocalized: (ids: readonly number[], language: LanguageEnum) =>
                Db.query(db => buildLocalizedCategoryBaseQuery(db, language).where(inArray(CategoryEntityTable.id, ids))),
            findAllNonSystem: Db.query(db =>
                db.query.CategoryEntityTable.findMany({
                    where: { RAW: isOwnRow, isSystemCategory: false }
                })
            )
        };
    })
}) {
    static readonly layer = Layer.effect(CategoryRepository, CategoryRepository.make);
}
