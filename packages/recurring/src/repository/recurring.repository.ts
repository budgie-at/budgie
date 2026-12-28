import {
    buildCategoryTranslationJoinCondition,
    RecurringSeriesKindEnum,
    BudgetSinkingFundEntityTable,
    CategoryEntityTable,
    DefaultCategoryTranslationEntityTable,
    Db,
    LanguageEnum,
    RecurringMatchSourceEnum,
    RecurringSeriesEntityTable,
    RecurringSeriesTransactionEntityTable,
    TransactionEntityTable
} from '@budgie/contracts';
import { and, asc, eq, getTableColumns, gte, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isEmptyArray } from '@rnw-community/shared';

import { RECURRING_TRACKED_KINDS } from '../constant/recurring-tracked-kinds.constant';

import {
    buildInstrumentRatesCte,
    chargeKindConditions,
    currentChargeCondition,
    liveLinkedTransactionCondition,
    selectCharges
} from './recurring-charge-query';

import type { RecurringChargeInterface } from '../interface/recurring-charge.interface';
import type { RecurringSeriesRowInterface } from '../interface/recurring-series-row.interface';
import type {
    RecurringSeriesCreateEntityInterface,
    RecurringSeriesTransactionCreateEntityInterface,
    RecurringSeriesTransactionEntityInterface
} from '@budgie/contracts';
import type { SQL } from 'drizzle-orm';

export class RecurringRepository extends Context.Service<RecurringRepository>()('@budgie/recurring/RecurringRepository', {
    make: Effect.suspend(() => {
        const mergeChargeEntries = (charges: readonly RecurringChargeInterface[]): RecurringChargeInterface[] => {
            const grouped = new Map<string, RecurringChargeInterface[]>();
            for (const charge of charges) {
                const key = `${charge.transactionId}|${charge.accountId}`;
                const entries = grouped.get(key) ?? [];
                entries.push(charge);
                grouped.set(key, entries);
            }

            return [...grouped.values()].map(entries => ({
                ...entries.reduce((largest, entry) => (entry.nativeAmount > largest.nativeAmount ? entry : largest)),
                nativeAmount: entries.reduce((total, entry) => total + entry.nativeAmount, 0),
                defaultAmount: entries.reduce((total, entry) => total + entry.defaultAmount, 0)
            }));
        };
        const queryCharges =
            (historical: boolean, defaultInstrumentId: number | null, kind: RecurringSeriesKindEnum) => (filter: SQL | undefined) =>
                Db.query(db =>
                    selectCharges(
                        db,
                        defaultInstrumentId,
                        sql<RecurringSeriesKindEnum>`${kind}`,
                        and(...chargeKindConditions[kind], ...(historical ? [] : [currentChargeCondition]), filter)
                    )
                ).pipe(Effect.map(mergeChargeEntries));
        const updateSeriesDeletedAt = (condition: SQL | undefined, deletedAt: Date | null) =>
            Db.query(db => db.update(RecurringSeriesEntityTable).set({ deletedAt, updatedAt: new Date() }).where(condition).returning());
        const findLinksWhere = (condition: SQL | undefined) =>
            Db.query(db => db.select().from(RecurringSeriesTransactionEntityTable).where(condition));

        return Effect.succeed({
            findCharges: (defaultInstrumentId: number | null, since: Date, kind = RecurringSeriesKindEnum.EXPENSE) =>
                queryCharges(false, defaultInstrumentId, kind)(gte(TransactionEntityTable.operatedAt, since)),
            findHistoricalCharges: (defaultInstrumentId: number | null, since: Date, kind = RecurringSeriesKindEnum.EXPENSE) =>
                queryCharges(true, defaultInstrumentId, kind)(gte(TransactionEntityTable.operatedAt, since)),
            findLinkedCharges: (defaultInstrumentId: number | null) =>
                Effect.forEach(
                    RECURRING_TRACKED_KINDS,
                    kind => queryCharges(true, defaultInstrumentId, kind)(liveLinkedTransactionCondition),
                    {
                        concurrency: 'unbounded'
                    }
                ).pipe(Effect.map(charges => charges.flat())),
            findChargeByTransactionId: (defaultInstrumentId: number | null, kind: RecurringSeriesKindEnum, transactionId: number) =>
                queryCharges(
                    true,
                    defaultInstrumentId,
                    kind
                )(eq(TransactionEntityTable.id, transactionId)).pipe(Effect.map(([charge]) => charge)),
            findMatchWatermark: (defaultInstrumentId: number | null, language: LanguageEnum) =>
                Db.query(db =>
                    db.get<{ readonly totalChanges: number }>(sql`SELECT total_changes() AS totalChanges`).pipe(
                        Effect.map(row => ({
                            db: db.$client,
                            revision: `${defaultInstrumentId ?? 'null'}:${language}:${row.totalChanges}`
                        }))
                    )
                ),
            findAllSeries: Db.query(db =>
                db
                    .select()
                    .from(RecurringSeriesEntityTable)
                    .where(isNull(RecurringSeriesEntityTable.deletedAt))
                    .orderBy(RecurringSeriesEntityTable.id)
            ),
            findSeriesById: (id: number) =>
                Db.query(db => db.select().from(RecurringSeriesEntityTable).where(eq(RecurringSeriesEntityTable.id, id)).limit(1)).pipe(
                    Effect.map(([series]) => series)
                ),
            findSeriesRows: (defaultInstrumentId: number | null, language: LanguageEnum, filter?: SQL) =>
                Db.query(db => {
                    const [distinct, rates] = buildInstrumentRatesCte(
                        db,
                        defaultInstrumentId,
                        RecurringSeriesEntityTable,
                        and(isNull(RecurringSeriesEntityTable.deletedAt), isNotNull(RecurringSeriesEntityTable.instrumentId))
                    );

                    return db
                        .with(distinct, rates)
                        .select({
                            ...getTableColumns(RecurringSeriesEntityTable),
                            defaultAmount: sql<number>`${RecurringSeriesEntityTable.amount} * COALESCE(${rates.rate}, 1.0)`,
                            categoryTitle: sql<
                                string | null
                            >`COALESCE(${DefaultCategoryTranslationEntityTable.title}, ${CategoryEntityTable.title})`,
                            categoryIcon: CategoryEntityTable.icon
                        })
                        .from(RecurringSeriesEntityTable)
                        .leftJoin(rates, eq(rates.instrumentId, RecurringSeriesEntityTable.instrumentId))
                        .leftJoin(CategoryEntityTable, eq(RecurringSeriesEntityTable.categoryId, CategoryEntityTable.id))
                        .leftJoin(DefaultCategoryTranslationEntityTable, buildCategoryTranslationJoinCondition(language))
                        .where(and(isNull(RecurringSeriesEntityTable.deletedAt), filter))
                        .orderBy(asc(RecurringSeriesEntityTable.id));
                }).pipe(Effect.map((rows): readonly RecurringSeriesRowInterface[] => rows)),
            createSeries: (input: RecurringSeriesCreateEntityInterface) =>
                Db.query(db => db.insert(RecurringSeriesEntityTable).values([input]).returning()).pipe(Effect.map(([series]) => series)),
            updateSeries: (id: number, input: Partial<RecurringSeriesCreateEntityInterface>) =>
                Db.query(db =>
                    db
                        .update(RecurringSeriesEntityTable)
                        .set({ ...input, updatedAt: new Date() })
                        .where(eq(RecurringSeriesEntityTable.id, id))
                        .returning()
                ).pipe(Effect.map(([series]) => series)),
            setSeriesDeletedAt: (id: number, deletedAt: Date | null) =>
                updateSeriesDeletedAt(eq(RecurringSeriesEntityTable.id, id), deletedAt).pipe(Effect.map(([series]) => series)),
            setSeriesDeletedAtByIds: (ids: readonly number[], deletedAt: Date | null) =>
                isEmptyArray(ids)
                    ? Effect.void
                    : updateSeriesDeletedAt(inArray(RecurringSeriesEntityTable.id, [...ids]), deletedAt).pipe(Effect.asVoid),
            findLinks: findLinksWhere(isNull(RecurringSeriesTransactionEntityTable.deletedAt)),
            findLinksByTransactionId: (transactionId: number) =>
                findLinksWhere(
                    and(
                        eq(RecurringSeriesTransactionEntityTable.transactionId, transactionId),
                        isNull(RecurringSeriesTransactionEntityTable.deletedAt)
                    )
                ),
            findSinkingFundSeriesIds: Db.query(db =>
                db
                    .selectDistinct({ seriesId: BudgetSinkingFundEntityTable.recurringSeriesId })
                    .from(BudgetSinkingFundEntityTable)
                    .where(isNotNull(BudgetSinkingFundEntityTable.recurringSeriesId))
            ).pipe(Effect.map(rows => new Set(rows.map(row => row.seriesId)))),
            findEverLinkedSeriesIds: Db.query(db =>
                db.selectDistinct({ seriesId: RecurringSeriesTransactionEntityTable.seriesId }).from(RecurringSeriesTransactionEntityTable)
            ).pipe(Effect.map(rows => new Set(rows.map(row => row.seriesId)))),
            findLinkByPair: (seriesId: number, transactionId: number) =>
                findLinksWhere(
                    and(
                        eq(RecurringSeriesTransactionEntityTable.seriesId, seriesId),
                        eq(RecurringSeriesTransactionEntityTable.transactionId, transactionId)
                    )
                ).pipe(Effect.map(([link]) => link)),
            findLinksDeletedAt: (seriesId: number, deletedAt: Date) =>
                findLinksWhere(
                    and(
                        eq(RecurringSeriesTransactionEntityTable.seriesId, seriesId),
                        eq(RecurringSeriesTransactionEntityTable.deletedAt, deletedAt)
                    )
                ),
            upsertAutoLinks: (inputs: readonly RecurringSeriesTransactionCreateEntityInterface[]) =>
                isEmptyArray(inputs)
                    ? Effect.succeed<readonly RecurringSeriesTransactionEntityInterface[]>([])
                    : Db.query(db =>
                          db
                              .insert(RecurringSeriesTransactionEntityTable)
                              .values([...inputs])
                              .onConflictDoUpdate({
                                  target: [
                                      RecurringSeriesTransactionEntityTable.seriesId,
                                      RecurringSeriesTransactionEntityTable.transactionId
                                  ],
                                  set: { deletedAt: null, cycleDate: sql`excluded.cycle_date`, updatedAt: new Date() },
                                  setWhere: and(
                                      isNotNull(RecurringSeriesTransactionEntityTable.deletedAt),
                                      eq(RecurringSeriesTransactionEntityTable.matchedBy, RecurringMatchSourceEnum.AUTO),
                                      eq(RecurringSeriesTransactionEntityTable.isExcluded, false)
                                  )
                              })
                              .returning()
                      ),
            insertLink: (input: RecurringSeriesTransactionCreateEntityInterface) =>
                Db.query(db => db.insert(RecurringSeriesTransactionEntityTable).values([input]).returning()).pipe(
                    Effect.map(([link]) => link)
                ),
            updateLink: (
                id: number,
                input: Partial<Pick<RecurringSeriesTransactionEntityInterface, 'cycleDate' | 'matchedBy' | 'isExcluded' | 'deletedAt'>>
            ) =>
                Db.query(db =>
                    db
                        .update(RecurringSeriesTransactionEntityTable)
                        .set({ ...input, updatedAt: new Date() })
                        .where(eq(RecurringSeriesTransactionEntityTable.id, id))
                        .returning()
                ).pipe(Effect.map(([link]) => link)),
            setLinksDeletedAt: (ids: readonly number[], deletedAt: Date | null) =>
                isEmptyArray(ids)
                    ? Effect.void
                    : Db.query(db =>
                          db
                              .update(RecurringSeriesTransactionEntityTable)
                              .set({ deletedAt, updatedAt: new Date() })
                              .where(inArray(RecurringSeriesTransactionEntityTable.id, [...ids]))
                      ).pipe(Effect.asVoid)
        });
    })
}) {
    static readonly layer = Layer.effect(RecurringRepository, RecurringRepository.make);
}
