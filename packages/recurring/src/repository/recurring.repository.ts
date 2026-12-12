import {
    getExchangeRateWithHistoricalFallbackSql,
    buildCategoryTranslationJoinCondition,
    buildSpendingEntryCondition,
    RecurringSeriesKindEnum,
    AccountEntityTable,
    BudgetSinkingFundEntityTable,
    transactionFilters,
    CategoryEntityTable,
    DefaultCategoryTranslationEntityTable,
    Db,
    LanguageEnum,
    RecurringMatchSourceEnum,
    RecurringSeriesEntityTable,
    RecurringSeriesTransactionEntityTable,
    TransactionEntityTable,
    TransactionEntryEntityTable,
    TransactionConsolidationTypeEnum,
    TransactionEntryTypeEnum,
    TransactionTypeEnum,
    YieldKindEnum
} from '@budgie/contracts';
import { and, asc, eq, getTableColumns, gt, gte, inArray, isNotNull, isNull, ne, or, sql } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined, isEmptyArray } from '@rnw-community/shared';

import { RECURRING_TRACKED_KINDS } from '../constant/recurring-tracked-kinds.constant';

import type { RecurringChargeInterface } from '../interface/recurring-charge.interface';
import type { RecurringSeriesRowInterface } from '../interface/recurring-series-row.interface';
import type {
    DB,
    RecurringSeriesCreateEntityInterface,
    RecurringSeriesTransactionCreateEntityInterface,
    RecurringSeriesTransactionEntityInterface
} from '@budgie/contracts';
import type { SQL } from 'drizzle-orm';

export class RecurringRepository extends Context.Service<RecurringRepository>()('@budgie/recurring/RecurringRepository', {
    make: Effect.suspend(() => {
        const buildInstrumentRatesCte = (
            db: DB,
            defaultInstrumentId: number | null,
            fromTable: typeof AccountEntityTable | typeof RecurringSeriesEntityTable,
            where?: SQL
        ) => {
            const distinct = db
                .$with('distinct_recurring_instruments')
                .as(db.selectDistinct({ instrumentId: fromTable.instrumentId }).from(fromTable).where(where));
            const rate = isDefined(defaultInstrumentId)
                ? sql<number>`COALESCE(${getExchangeRateWithHistoricalFallbackSql(defaultInstrumentId, sql.raw('distinct_recurring_instruments.instrument_id'))}, 1.0)`
                : sql<number>`1.0`;
            const rates = db.$with('recurring_instrument_rates').as(
                db
                    .select({ instrumentId: distinct.instrumentId, rate: rate.as('rate') })
                    .from(distinct)
                    .groupBy(distinct.instrumentId)
            );

            return [distinct, rates] as const;
        };
        const kindConditions = {
            [RecurringSeriesKindEnum.EXPENSE]: [
                eq(TransactionEntityTable.type, TransactionTypeEnum.EXPENSE),
                eq(TransactionEntryEntityTable.type, TransactionEntryTypeEnum.CREDIT)
            ],
            [RecurringSeriesKindEnum.INCOME]: [
                eq(TransactionEntityTable.type, TransactionTypeEnum.INCOME),
                eq(TransactionEntryEntityTable.type, TransactionEntryTypeEnum.DEBIT),
                or(isNull(TransactionEntityTable.yieldKind), eq(TransactionEntityTable.yieldKind, YieldKindEnum.NONE)),
                or(
                    isNull(TransactionEntityTable.consolidationType),
                    ne(TransactionEntityTable.consolidationType, TransactionConsolidationTypeEnum.REFUND)
                )
            ]
        } as const;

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
        const categorizedTransactions = sql`${TransactionEntityTable.id} IN (SELECT ${TransactionEntryEntityTable.transactionId} FROM ${TransactionEntryEntityTable} WHERE ${TransactionEntryEntityTable.categoryId} IS NOT NULL AND ${TransactionEntryEntityTable.deletedAt} IS NULL)`;
        const queryCharges =
            (historical: boolean, defaultInstrumentId: number | null, kind: RecurringSeriesKindEnum) => (filter: SQL | undefined) =>
                Db.query(db => {
                    const [distinct, rates] = buildInstrumentRatesCte(db, defaultInstrumentId, AccountEntityTable);

                    return db
                        .with(distinct, rates)
                        .select({
                            transactionId: TransactionEntityTable.id,
                            operatedAt: TransactionEntityTable.operatedAt,
                            title: TransactionEntityTable.title,
                            comment: TransactionEntityTable.comment,
                            defaultAmount: sql<number>`${TransactionEntryEntityTable.amount} * COALESCE(${rates.rate}, 1.0)`,
                            kind: sql<RecurringSeriesKindEnum>`${kind}`,
                            nativeAmount: TransactionEntryEntityTable.amount,
                            instrumentId: AccountEntityTable.instrumentId,
                            counterpartyIban: TransactionEntryEntityTable.toIban,
                            accountId: AccountEntityTable.id,
                            categoryId: TransactionEntryEntityTable.categoryId
                        })
                        .from(TransactionEntityTable)
                        .innerJoin(TransactionEntryEntityTable, eq(TransactionEntryEntityTable.transactionId, TransactionEntityTable.id))
                        .innerJoin(AccountEntityTable, eq(TransactionEntryEntityTable.accountId, AccountEntityTable.id))
                        .leftJoin(rates, eq(rates.instrumentId, AccountEntityTable.instrumentId))
                        .where(
                            and(
                                ...kindConditions[kind],
                                transactionFilters.buildVisibleTransactionCondition(),
                                transactionFilters.buildCategorizableEntryCondition(),
                                transactionFilters.buildNonDebtAccountCondition(),
                                ...(historical ? [] : [buildSpendingEntryCondition(), eq(AccountEntityTable.isActive, true)]),
                                gt(TransactionEntryEntityTable.amount, 0),
                                or(ne(TransactionEntityTable.title, ''), ne(TransactionEntityTable.comment, ''), categorizedTransactions),
                                filter
                            )
                        );
                }).pipe(Effect.map(mergeChargeEntries));
        const liveLinkedTransactions = sql`${TransactionEntityTable.id} IN (SELECT ${RecurringSeriesTransactionEntityTable.transactionId} FROM ${RecurringSeriesTransactionEntityTable} WHERE ${RecurringSeriesTransactionEntityTable.deletedAt} IS NULL)`;
        const updateSeriesDeletedAt = (condition: SQL | undefined, deletedAt: Date | null) =>
            Db.query(db => db.update(RecurringSeriesEntityTable).set({ deletedAt, updatedAt: new Date() }).where(condition).returning());
        const findLinksWhere = (condition: SQL | undefined) =>
            Db.query(db => db.select().from(RecurringSeriesTransactionEntityTable).where(condition));

        return Effect.succeed({
            findCharges: (
                defaultInstrumentId: number | null,
                since: Date,
                kind: RecurringSeriesKindEnum = RecurringSeriesKindEnum.EXPENSE
            ) => queryCharges(false, defaultInstrumentId, kind)(gte(TransactionEntityTable.operatedAt, since)),
            findHistoricalCharges: (
                defaultInstrumentId: number | null,
                since: Date,
                kind: RecurringSeriesKindEnum = RecurringSeriesKindEnum.EXPENSE
            ) => queryCharges(true, defaultInstrumentId, kind)(gte(TransactionEntityTable.operatedAt, since)),
            findLinkedCharges: (defaultInstrumentId: number | null) =>
                Effect.forEach(RECURRING_TRACKED_KINDS, kind => queryCharges(true, defaultInstrumentId, kind)(liveLinkedTransactions), {
                    concurrency: 'unbounded'
                }).pipe(Effect.map(charges => charges.flat())),
            findChargeByTransactionId: (defaultInstrumentId: number | null, kind: RecurringSeriesKindEnum, transactionId: number) =>
                queryCharges(
                    true,
                    defaultInstrumentId,
                    kind
                )(eq(TransactionEntityTable.id, transactionId)).pipe(Effect.map(([charge]) => charge)),
            findMatchWatermark: (defaultInstrumentId: number | null, language: LanguageEnum) =>
                Db.unsafeRead<{ readonly watermark: string }>(
                    `SELECT COALESCE(tx.u, 'null') || '|' || tx.c || '|' || COALESCE(tx.m, 'null') || '|' || COALESCE(tx.a, 0) || '|' || COALESCE(rs.u, 'null') || '|' || COALESCE(rs.a, 0) || '|' || COALESCE(rs.m, 'null') || '|' || COALESCE(rst.u, 'null') || '|' || COALESCE(rst.a, 0) AS watermark FROM (SELECT MAX(updated_at) AS u, COUNT(id) AS c, MAX(id) AS m, SUM(CASE WHEN deleted_at IS NULL THEN 1 ELSE 0 END) AS a FROM transactions) tx CROSS JOIN (SELECT MAX(updated_at) AS u, SUM(CASE WHEN deleted_at IS NULL THEN 1 ELSE 0 END) AS a, MAX(id) AS m FROM recurring_series) rs CROSS JOIN (SELECT MAX(updated_at) AS u, SUM(CASE WHEN deleted_at IS NULL THEN 1 ELSE 0 END) AS a FROM recurring_series_transaction) rst`,
                    []
                ).pipe(Effect.map(([row]) => `${defaultInstrumentId ?? 'null'}|${language}|${row.watermark}`)),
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
