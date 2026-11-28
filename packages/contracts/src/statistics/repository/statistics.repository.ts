/* eslint-disable max-lines -- File owns the single multi-stage statistics SQL aggregation pipeline that must stay together */
import { SQL, and, desc, eq, getTableColumns, gte, inArray, isNotNull, isNull, lte, ne, notInArray, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined, isNotEmptyArray, isNotEmptyString } from '@rnw-community/shared';

import { LanguageEnum } from '../../@generic/enum/language.enum';
import { transactionFilters } from '../../@generic/repository/base-transaction-filter.repository';
import { Db } from '../../@generic/service/db.service';
import { buildCategoryTranslationJoinCondition } from '../../@generic/utils/build-category-translation-join-condition.util';
import { buildConversionRateSql } from '../../@generic/utils/build-conversion-rate-sql.util';
import { buildEntryBaseValueSql } from '../../@generic/utils/build-entry-base-value-sql.util';
import { roundToMinorUnitSql } from '../../@generic/utils/round-to-minor-unit-sql.util';
import { CRYPTO_ACCOUNT_TYPES } from '../../account/constant/crypto-account-types.constant';
import { LIQUID_ACCOUNT_TYPES } from '../../account/constant/liquid-account-types.constant';
import { AccountEntityTable } from '../../account/table/account-entity.table';
import { DefaultCategoryTranslationEntityTable } from '../../category-translation/table/default-category-translation-entity.table';
import { CategoryEntityTable } from '../../category/table/category-entity.table';
import { InstrumentEntityTable } from '../../instrument/table/instrument-entity.table';
import { RunwayDriverDimensionEnum } from '../../runway/enum/runway-driver-dimension.enum';
import { TagEntityTable } from '../../tag/table/tag-entity.table';
import { TransactionEntryTypeEnum } from '../../transaction-entry/enum/transaction-entry-type.enum';
import { TransactionEntryEntityTable } from '../../transaction-entry/table/transaction-entry-entity.table';
import { buildSpendingEntryCondition } from '../../transaction-entry/utils/build-spending-entry-condition.util';
import { TransactionTagsEntityTable } from '../../transaction-tags/table/transaction-tags-entity.table';
import { TransactionConsolidationTypeEnum } from '../../transaction/enum/transaction-consolidation-type.enum';
import { TransactionTypeEnum } from '../../transaction/enum/transaction-type.enum';
import { TransactionFilterInterface } from '../../transaction/interface/transaction-filter.interface';
import { TransactionEntityTable } from '../../transaction/table/transaction-entity.table';
import { StatisticsFilterInterface } from '../interface/statistics-filter.interface';

import type { DB } from '../../@generic/type/db.type';
import type { TransactionTitleSearchQueryInterface } from '../interface/transaction-title-search-query.interface';
import type { SQLiteColumn, SelectedFields } from 'drizzle-orm/sqlite-core';

export class StatisticsRepository extends Context.Service<StatisticsRepository>()('@budgie/contracts/StatisticsRepository', {
    make: Effect.sync(() => {
        const buildTypeCondition = (type: TransactionTypeEnum, categoryIds: number[] | null) =>
            type === TransactionTypeEnum.EXPENSE && isNotEmptyArray(categoryIds)
                ? and(
                      transactionFilters.buildExpenseAnalyticsEntryCondition(),
                      inArray(TransactionEntryEntityTable.categoryId, categoryIds),
                      ne(TransactionEntityTable.type, TransactionTypeEnum.ADJUSTMENT)
                  )
                : eq(TransactionEntityTable.type, type);

        const buildSpendingTransactionIdsQuery = (
            db: DB,
            baseWhere: SQL | undefined,
            type: TransactionTypeEnum | null,
            categoryIds: number[] | null
        ) =>
            db
                .selectDistinct({ id: TransactionEntityTable.id })
                .from(TransactionEntityTable)
                .innerJoin(TransactionEntryEntityTable, eq(TransactionEntryEntityTable.transactionId, TransactionEntityTable.id))
                .innerJoin(AccountEntityTable, eq(TransactionEntryEntityTable.accountId, AccountEntityTable.id))
                .where(
                    and(
                        baseWhere,
                        transactionFilters.buildPrimaryLedgerEntryCondition(),
                        transactionFilters.buildNonDebtAccountCondition(),
                        buildSpendingEntryCondition(),
                        ...(isDefined(type) ? [buildTypeCondition(type, categoryIds)] : [])
                    )
                );

        const buildExcludedCategoryCondition = (db: DB, categoryIds: number[]) =>
            inArray(
                TransactionEntityTable.id,
                db
                    .select({ transactionId: TransactionEntryEntityTable.transactionId })
                    .from(TransactionEntryEntityTable)
                    .where(
                        and(
                            or(
                                isNull(TransactionEntryEntityTable.categoryId),
                                notInArray(TransactionEntryEntityTable.categoryId, categoryIds)
                            ),
                            transactionFilters.buildLedgerEntryCondition()
                        )
                    )
            );

        const buildStatisticsFilterWhere = (db: DB, filters: StatisticsFilterInterface) =>
            and(
                transactionFilters.buildFilterWhere(filters),
                ...(isNotEmptyArray(filters.excludedCategoryIds) ? [buildExcludedCategoryCondition(db, filters.excludedCategoryIds)] : [])
            );

        const buildCorrelatedEntryBaseValueSql = (defaultInstrumentId: number, entryAlias: string, accountAlias: string) =>
            sql<number>`CASE
            WHEN ${sql.raw(entryAlias)}.base_instrument_id = ${defaultInstrumentId} THEN ${sql.raw(entryAlias)}.base_amount
            WHEN ${sql.raw(accountAlias)}.instrument_id = ${defaultInstrumentId} THEN ${sql.raw(entryAlias)}.amount
            ELSE ROUND(${sql.raw(entryAlias)}.amount * ${buildConversionRateSql(defaultInstrumentId, sql.raw(`${accountAlias}.instrument_id`))})
        END`;

        const buildRefundTotalBaseAmountSql = (defaultInstrumentId: number) =>
            sql<number>`COALESCE((
            SELECT SUM(${buildCorrelatedEntryBaseValueSql(defaultInstrumentId, 'refund_entry', 'refund_account')})
            FROM transaction_entries refund_entry
            INNER JOIN accounts refund_account ON refund_account.id = refund_entry.account_id
            WHERE refund_entry.transaction_id = ${TransactionEntryEntityTable.transactionId}
              AND refund_entry.original_transaction_id IS NOT NULL
              AND refund_entry.deleted_at IS NULL
              AND refund_entry.type = ${TransactionEntryTypeEnum.DEBIT}
        ), 0)`;

        const buildRefundAdjustedCreditBaseAmountSql = (defaultInstrumentId: number) => {
            const creditValueSql = roundToMinorUnitSql(
                buildCorrelatedEntryBaseValueSql(defaultInstrumentId, 'ledger_credit', 'ledger_account')
            );
            const precedingCreditSql = sql`COALESCE(SUM(CASE WHEN ledger_credit.id < ${TransactionEntryEntityTable.id} THEN ${creditValueSql} END), 0)`;
            const allocateNetSql = (cumulativeCreditSql: SQL) =>
                roundToMinorUnitSql(
                    sql`${cumulativeCreditSql} - ${buildRefundTotalBaseAmountSql(defaultInstrumentId)} * (${cumulativeCreditSql}) * 1.0 / NULLIF(SUM(${creditValueSql}), 0)`
                );

            return sql<number>`(
            SELECT ${allocateNetSql(sql`${precedingCreditSql} + ${buildEntryBaseValueSql(defaultInstrumentId)}`)} - ${allocateNetSql(precedingCreditSql)}
            FROM transaction_entries ledger_credit
            INNER JOIN accounts ledger_account ON ledger_account.id = ledger_credit.account_id
            WHERE ledger_credit.transaction_id = ${TransactionEntryEntityTable.transactionId}
              AND ledger_credit.original_transaction_id IS NULL
              AND ledger_credit.deleted_at IS NULL
              AND ledger_credit.type = ${TransactionEntryTypeEnum.CREDIT}
        )`;
        };

        const buildRefundAwareBaseAmountSql = (defaultInstrumentId: number) =>
            sql<number>`COALESCE(SUM(CASE
            WHEN ${TransactionEntityTable.consolidationType} = ${TransactionConsolidationTypeEnum.REFUND}
                 AND ${TransactionEntryEntityTable.type} = ${TransactionEntryTypeEnum.CREDIT}
            THEN ${buildRefundAdjustedCreditBaseAmountSql(defaultInstrumentId)}
            ELSE ${buildEntryBaseValueSql(defaultInstrumentId)}
        END), 0)`;

        const buildOperatedWithinCondition = (column: SQLiteColumn, date: TransactionFilterInterface['date']) =>
            and(...(isDefined(date?.from) ? [gte(column, date.from)] : []), ...(isDefined(date?.to) ? [lte(column, date.to)] : []));

        const buildLedgerEntriesQuery = <TSelection extends SelectedFields>(db: DB, selectFields: TSelection) =>
            db.select(selectFields).from(TransactionEntryEntityTable);

        const buildBreakdownQuery = <TSelection extends SelectedFields>(db: DB, selectFields: TSelection, amountSql: SQL<number>) =>
            buildLedgerEntriesQuery(db, {
                ...selectFields,
                amount: amountSql.as('amount'),
                transactionCount: sql<number>`COUNT(DISTINCT ${TransactionEntryEntityTable.transactionId})`.as('transaction_count')
            })
                .innerJoin(TransactionEntityTable, eq(TransactionEntryEntityTable.transactionId, TransactionEntityTable.id))
                .innerJoin(AccountEntityTable, eq(TransactionEntryEntityTable.accountId, AccountEntityTable.id));

        const buildCategoryBreakdownQuery = (db: DB, defaultInstrumentId: number, language: LanguageEnum, where: SQL | undefined) => {
            const amountSql = buildRefundAwareBaseAmountSql(defaultInstrumentId);
            const categoryTitleSql = sql<string>`COALESCE(${DefaultCategoryTranslationEntityTable.title}, ${CategoryEntityTable.title})`;

            return buildBreakdownQuery(
                db,
                { category: { ...getTableColumns(CategoryEntityTable), title: categoryTitleSql.as('title') } },
                amountSql
            )
                .leftJoin(CategoryEntityTable, eq(TransactionEntryEntityTable.categoryId, CategoryEntityTable.id))
                .leftJoin(DefaultCategoryTranslationEntityTable, buildCategoryTranslationJoinCondition(language))
                .where(where)
                .groupBy(TransactionEntryEntityTable.categoryId, categoryTitleSql)
                .having(ne(amountSql, 0))
                .orderBy(desc(amountSql));
        };

        const buildTagBreakdownQuery = (db: DB, defaultInstrumentId: number, where: SQL | undefined) => {
            const amountSql = buildRefundAwareBaseAmountSql(defaultInstrumentId);

            return buildBreakdownQuery(db, { tag: TagEntityTable }, amountSql)
                .leftJoin(TransactionTagsEntityTable, eq(TransactionEntityTable.id, TransactionTagsEntityTable.transactionId))
                .leftJoin(TagEntityTable, eq(TransactionTagsEntityTable.tagId, TagEntityTable.id))
                .where(where)
                .groupBy(TagEntityTable.id)
                .having(ne(amountSql, 0))
                .orderBy(desc(amountSql));
        };

        const buildMerchantBreakdownQuery = (db: DB, defaultInstrumentId: number, where: SQL | undefined) => {
            const amountSql = buildRefundAwareBaseAmountSql(defaultInstrumentId);
            const titleSql = sql<string>`COALESCE(NULLIF(${TransactionEntityTable.title}, ''), ${TransactionEntityTable.comment})`;
            const isCommentTitleSql = sql<number>`CASE WHEN ${titleSql} = ${TransactionEntityTable.comment} THEN 1 ELSE 0 END`;

            return buildBreakdownQuery(
                db,
                {
                    title: titleSql.as('merchant_title'),
                    isCommentTitle: isCommentTitleSql.as('is_comment_title'),
                    externalSource: TransactionEntityTable.externalSource
                },
                amountSql
            )
                .where(where)
                .groupBy(titleSql, isCommentTitleSql, TransactionEntityTable.externalSource)
                .having(ne(amountSql, 0))
                .orderBy(desc(amountSql));
        };

        const buildAccountBreakdownQuery = (db: DB, defaultInstrumentId: number, where: SQL | undefined) => {
            const amountSql = buildRefundAwareBaseAmountSql(defaultInstrumentId);

            return buildBreakdownQuery(db, { account: { id: AccountEntityTable.id, title: AccountEntityTable.title } }, amountSql)
                .where(where)
                .groupBy(AccountEntityTable.id)
                .having(ne(amountSql, 0))
                .orderBy(desc(amountSql));
        };

        const escapeLikePattern = (value: string) => value.replaceAll(/[\\%_]/gu, match => `\\${match}`);

        const toSentenceCase = (value: string) => `${value.charAt(0).toUpperCase()}${value.slice(1).toLowerCase()}`;

        const toTitleCase = (value: string) => value.split(' ').map(toSentenceCase).join(' ');

        const buildTitleMatchCondition = (titleQuery: string) => {
            const variants = /^\p{ASCII}*$/u.test(titleQuery)
                ? [titleQuery]
                : [
                      ...new Set([
                          titleQuery,
                          titleQuery.toLowerCase(),
                          titleQuery.toUpperCase(),
                          toTitleCase(titleQuery),
                          toSentenceCase(titleQuery)
                      ])
                  ];

            return or(
                ...variants.flatMap(variant => {
                    const pattern = `%${escapeLikePattern(variant)}%`;

                    return [
                        sql`${TransactionEntityTable.title} LIKE ${pattern} ESCAPE '\\'`,
                        sql`${TransactionEntityTable.comment} LIKE ${pattern} ESCAPE '\\'`
                    ];
                })
            );
        };

        const buildIncomeBreakdownWhere = (db: DB, filters: TransactionFilterInterface) =>
            and(
                inArray(
                    TransactionEntityTable.id,
                    db
                        .selectDistinct({ transactionId: TransactionEntityTable.id })
                        .from(TransactionEntityTable)
                        .where(
                            and(transactionFilters.buildFilterWhere(filters), eq(TransactionEntityTable.type, TransactionTypeEnum.INCOME))
                        )
                ),
                transactionFilters.buildPrimaryLedgerEntryCondition(),
                transactionFilters.buildNonDebtAccountCondition(),
                buildSpendingEntryCondition()
            );

        const buildStatisticsWhere = (filters: TransactionFilterInterface) => {
            const baseWhere = transactionFilters.buildFilterWhere(filters);

            return and(baseWhere, ne(TransactionEntityTable.type, TransactionTypeEnum.ADJUSTMENT), buildSpendingEntryCondition());
        };

        const buildExpenseBreakdownWhere = (filters: TransactionFilterInterface, extraCondition?: SQL) =>
            and(
                buildStatisticsWhere(filters),
                transactionFilters.buildExpenseAnalyticsEntryCondition(),
                transactionFilters.buildPrimaryLedgerEntryCondition(),
                transactionFilters.buildNonDebtAccountCondition(),
                extraCondition
            );

        const buildVisibleNonDebtEntryCondition = (type: TransactionEntryTypeEnum) =>
            sql`
            ${TransactionEntryEntityTable.type} = ${type}
            AND ${TransactionEntityTable.type} != ${TransactionTypeEnum.TRANSFER}
            AND ${TransactionEntityTable.type} != ${TransactionTypeEnum.DEBT}
            AND ${transactionFilters.buildNonDebtAccountCondition()}
        `;

        const buildIncomeEntryValueSql = (defaultInstrumentId: number) =>
            sql<number>`CASE
            WHEN ${TransactionEntityTable.consolidationType} = ${TransactionConsolidationTypeEnum.REFUND}
                 AND ${TransactionEntryEntityTable.type} = ${TransactionEntryTypeEnum.DEBIT}
            THEN 0
            WHEN ${buildVisibleNonDebtEntryCondition(TransactionEntryTypeEnum.DEBIT)}
            THEN ${buildEntryBaseValueSql(defaultInstrumentId)}
            ELSE 0
        END`;

        const buildExpenseEntryValueSql = (defaultInstrumentId: number) =>
            sql<number>`CASE
            WHEN ${TransactionEntityTable.consolidationType} = ${TransactionConsolidationTypeEnum.REFUND}
                 AND ${TransactionEntryEntityTable.type} = ${TransactionEntryTypeEnum.CREDIT}
                 AND ${transactionFilters.buildNonDebtAccountCondition()}
            THEN ${buildRefundAdjustedCreditBaseAmountSql(defaultInstrumentId)}
            WHEN ${TransactionEntryEntityTable.type} = ${TransactionEntryTypeEnum.FEE}
                 AND ${transactionFilters.buildNonDebtAccountCondition()}
            THEN ${buildEntryBaseValueSql(defaultInstrumentId)}
            WHEN ${buildVisibleNonDebtEntryCondition(TransactionEntryTypeEnum.CREDIT)}
            THEN ${buildEntryBaseValueSql(defaultInstrumentId)}
            ELSE 0
        END`;

        const buildIncomeTotalSql = (defaultInstrumentId: number) =>
            sql<number>`COALESCE(SUM(${buildIncomeEntryValueSql(defaultInstrumentId)}), 0)`;

        const buildExpenseTotalSql = (defaultInstrumentId: number) =>
            sql<number>`COALESCE(SUM(${buildExpenseEntryValueSql(defaultInstrumentId)}), 0)`;

        const buildIncomeExpenseFields = (defaultInstrumentId: number) => ({
            income: buildIncomeTotalSql(defaultInstrumentId).as('income'),
            expense: buildExpenseTotalSql(defaultInstrumentId).as('expense')
        });

        const buildRunwayDriverFields = (monthSql: SQL<string>, amountSql: SQL<number>) => ({
            month: monthSql.as('month'),
            amount: amountSql.as('amount')
        });

        const buildStatisticsLedgerWhere = (filters: TransactionFilterInterface, extraCondition?: SQL) =>
            and(buildStatisticsWhere(filters), transactionFilters.buildPrimaryLedgerEntryCondition(), extraCondition);

        const buildRunwayMonthSql = () => sql<string>`strftime('%Y-%m', ${TransactionEntityTable.operatedAt}, 'unixepoch', 'localtime')`;

        const buildRunwayWhere = (filters: TransactionFilterInterface, months: number, isCryptoIncluded: boolean) => {
            const windowStartEpoch = sql`unixepoch(strftime('%Y-%m-01', 'now', 'localtime', 'start of month', ${`-${months} months`}), 'utc')`;
            const currentMonthStartEpoch = sql`unixepoch(strftime('%Y-%m-01', 'now', 'localtime'), 'utc')`;

            return buildStatisticsLedgerWhere(
                filters,
                and(
                    sql`${TransactionEntityTable.operatedAt} >= ${windowStartEpoch}`,
                    sql`${TransactionEntityTable.operatedAt} < ${currentMonthStartEpoch}`,
                    inArray(
                        AccountEntityTable.type,
                        isCryptoIncluded ? [...LIQUID_ACCOUNT_TYPES, ...CRYPTO_ACCOUNT_TYPES] : LIQUID_ACCOUNT_TYPES
                    ),
                    eq(AccountEntityTable.isActive, true),
                    isNull(AccountEntityTable.deletedAt)
                )
            );
        };

        const buildRunwayDriverSeriesBaseQuery = (
            db: DB,
            idColumn: typeof CategoryEntityTable.id | typeof TagEntityTable.id,
            titleSql: SQL<string>,
            amountSql: SQL<number>
        ) =>
            buildLedgerEntriesQuery(db, {
                id: idColumn,
                title: titleSql.as('title'),
                ...buildRunwayDriverFields(buildRunwayMonthSql(), amountSql)
            })
                .innerJoin(TransactionEntityTable, eq(TransactionEntryEntityTable.transactionId, TransactionEntityTable.id))
                .innerJoin(AccountEntityTable, eq(TransactionEntryEntityTable.accountId, AccountEntityTable.id));

        const buildRunwayCategoryDriverSeriesQuery = (
            db: DB,
            defaultInstrumentId: number,
            language: LanguageEnum,
            where: SQL | undefined
        ) => {
            const amountSql = buildExpenseTotalSql(defaultInstrumentId);
            const monthSql = buildRunwayMonthSql();
            const categoryTitleSql = sql<string>`COALESCE(${DefaultCategoryTranslationEntityTable.title}, ${CategoryEntityTable.title}, '')`;

            return buildRunwayDriverSeriesBaseQuery(db, CategoryEntityTable.id, categoryTitleSql, amountSql)
                .leftJoin(CategoryEntityTable, eq(TransactionEntryEntityTable.categoryId, CategoryEntityTable.id))
                .leftJoin(DefaultCategoryTranslationEntityTable, buildCategoryTranslationJoinCondition(language))
                .where(where)
                .groupBy(CategoryEntityTable.id, categoryTitleSql, monthSql)
                .orderBy(monthSql, desc(amountSql));
        };

        const buildRunwayTagDriverSeriesQuery = (db: DB, defaultInstrumentId: number, where: SQL | undefined) => {
            const amountSql = buildExpenseTotalSql(defaultInstrumentId);
            const monthSql = buildRunwayMonthSql();
            const tagTitleSql = sql<string>`COALESCE(${TagEntityTable.title}, '')`;

            return buildRunwayDriverSeriesBaseQuery(db, TagEntityTable.id, tagTitleSql, amountSql)
                .leftJoin(TransactionTagsEntityTable, eq(TransactionTagsEntityTable.transactionId, TransactionEntityTable.id))
                .leftJoin(TagEntityTable, eq(TransactionTagsEntityTable.tagId, TagEntityTable.id))
                .where(where)
                .groupBy(TagEntityTable.id, tagTitleSql, monthSql)
                .orderBy(monthSql, desc(amountSql));
        };

        return {
            getTransactions: (filters: StatisticsFilterInterface, limit: number, language: LanguageEnum) =>
                Db.query(db => {
                    const transactionIds = buildSpendingTransactionIdsQuery(
                        db,
                        buildStatisticsFilterWhere(db, filters),
                        filters.type,
                        filters.categoryIds
                    );

                    return db.query.TransactionEntityTable.findMany({
                        with: transactionFilters.buildFullTransactionRelations(language),
                        where: {
                            RAW: (transactionTable, { inArray: inTransactionIds }) => inTransactionIds(transactionTable.id, transactionIds)
                        },
                        orderBy: (transaction, { desc: descFn }) => [descFn(transaction.operatedAt), descFn(transaction.id)],
                        limit
                    });
                }),

            getTotalIncomeAndExpenseQuery: (filters: TransactionFilterInterface, defaultInstrumentId: number) =>
                Db.query(db =>
                    buildLedgerEntriesQuery(db, buildIncomeExpenseFields(defaultInstrumentId))
                        .innerJoin(TransactionEntityTable, eq(TransactionEntryEntityTable.transactionId, TransactionEntityTable.id))
                        .innerJoin(AccountEntityTable, eq(TransactionEntryEntityTable.accountId, AccountEntityTable.id))
                        .where(buildStatisticsLedgerWhere(filters))
                ),

            hasIncomeOrExpenseQuery: (filters: TransactionFilterInterface) =>
                Db.query(db =>
                    buildLedgerEntriesQuery(db, { id: TransactionEntryEntityTable.id })
                        .innerJoin(TransactionEntityTable, eq(TransactionEntryEntityTable.transactionId, TransactionEntityTable.id))
                        .where(
                            and(
                                buildStatisticsLedgerWhere(filters),
                                inArray(TransactionEntityTable.type, [TransactionTypeEnum.INCOME, TransactionTypeEnum.EXPENSE])
                            )
                        )
                        .limit(1)
                ),

            getRunwaySeriesQuery: (
                filters: TransactionFilterInterface,
                defaultInstrumentId: number,
                months: number,
                isCryptoIncluded: boolean
            ) =>
                Db.query(db => {
                    const monthSql = buildRunwayMonthSql();

                    return buildLedgerEntriesQuery(db, { month: monthSql.as('month'), ...buildIncomeExpenseFields(defaultInstrumentId) })
                        .innerJoin(TransactionEntityTable, eq(TransactionEntryEntityTable.transactionId, TransactionEntityTable.id))
                        .innerJoin(AccountEntityTable, eq(TransactionEntryEntityTable.accountId, AccountEntityTable.id))
                        .where(buildRunwayWhere(filters, months, isCryptoIncluded))
                        .groupBy(monthSql)
                        .orderBy(monthSql);
                }),

            // eslint-disable-next-line @typescript-eslint/max-params -- Runway drivers keep the mandated positional signature (filters, defaultInstrumentId, dimension, months, language, isCryptoIncluded)
            getRunwayDriverSeriesQuery: (
                filters: TransactionFilterInterface,
                defaultInstrumentId: number,
                dimension: RunwayDriverDimensionEnum,
                months: number,
                language: LanguageEnum,
                isCryptoIncluded: boolean
            ) =>
                Db.query(db =>
                    dimension === RunwayDriverDimensionEnum.CATEGORY
                        ? buildRunwayCategoryDriverSeriesQuery(
                              db,
                              defaultInstrumentId,
                              language,
                              buildRunwayWhere(filters, months, isCryptoIncluded)
                          )
                        : buildRunwayTagDriverSeriesQuery(db, defaultInstrumentId, buildRunwayWhere(filters, months, isCryptoIncluded))
                ),

            getIncomeByCategoryQuery: (filters: TransactionFilterInterface, defaultInstrumentId: number, language: LanguageEnum) =>
                Db.query(db => buildCategoryBreakdownQuery(db, defaultInstrumentId, language, buildIncomeBreakdownWhere(db, filters))),

            getExpenseByCategoryQuery: (filters: TransactionFilterInterface, defaultInstrumentId: number, language: LanguageEnum) =>
                Db.query(db => buildCategoryBreakdownQuery(db, defaultInstrumentId, language, buildExpenseBreakdownWhere(filters))),

            getIncomeByTagQuery: (filters: TransactionFilterInterface, defaultInstrumentId: number) =>
                Db.query(db => buildTagBreakdownQuery(db, defaultInstrumentId, buildIncomeBreakdownWhere(db, filters))),

            getExpenseByTagQuery: (filters: TransactionFilterInterface, defaultInstrumentId: number) =>
                Db.query(db =>
                    buildTagBreakdownQuery(
                        db,
                        defaultInstrumentId,
                        buildExpenseBreakdownWhere(
                            filters,
                            or(ne(TransactionEntityTable.type, TransactionTypeEnum.TRANSFER), isNotNull(TransactionTagsEntityTable.tagId))
                        )
                    )
                ),

            getIncomeByMerchantQuery: (filters: TransactionFilterInterface, defaultInstrumentId: number) =>
                Db.query(db => buildMerchantBreakdownQuery(db, defaultInstrumentId, buildIncomeBreakdownWhere(db, filters))),

            getExpenseByMerchantQuery: (filters: TransactionFilterInterface, defaultInstrumentId: number) =>
                Db.query(db => buildMerchantBreakdownQuery(db, defaultInstrumentId, buildExpenseBreakdownWhere(filters))),

            getIncomeByAccountQuery: (filters: TransactionFilterInterface, defaultInstrumentId: number) =>
                Db.query(db => buildAccountBreakdownQuery(db, defaultInstrumentId, buildIncomeBreakdownWhere(db, filters))),

            getExpenseByAccountQuery: (filters: TransactionFilterInterface, defaultInstrumentId: number) =>
                Db.query(db => buildAccountBreakdownQuery(db, defaultInstrumentId, buildExpenseBreakdownWhere(filters))),

            findTransactionsByTitleQuery: Effect.fn('StatisticsRepository.findTransactionsByTitleQuery')(function* ({
                filters,
                titleQuery,
                defaultInstrumentId,
                language,
                limit
            }: TransactionTitleSearchQueryInterface) {
                const trimmedQuery = titleQuery.trim();

                if (!isNotEmptyString(trimmedQuery)) {
                    return [];
                }

                return yield* Db.query(db => {
                    const categoryTitleSql = sql<
                        string | null
                    >`COALESCE(${DefaultCategoryTranslationEntityTable.title}, ${CategoryEntityTable.title})`;

                    return buildLedgerEntriesQuery(db, {
                        transactionId: TransactionEntityTable.id,
                        type: TransactionEntityTable.type,
                        title: TransactionEntityTable.title,
                        comment: TransactionEntityTable.comment,
                        externalSource: TransactionEntityTable.externalSource,
                        operatedAt: TransactionEntityTable.operatedAt,
                        amount: sql<number>`SUM(${TransactionEntryEntityTable.amount})`.as('amount'),
                        baseAmount: sql<number>`SUM(${buildEntryBaseValueSql(defaultInstrumentId)})`.as('base_amount'),
                        instrumentId: InstrumentEntityTable.id,
                        instrumentCode: InstrumentEntityTable.code,
                        instrumentSymbol: InstrumentEntityTable.symbol,
                        categoryTitle: sql<
                            string | null
                        >`CASE WHEN COUNT(DISTINCT ${TransactionEntryEntityTable.categoryId}) = 1 THEN MIN(${categoryTitleSql}) END`.as(
                            'category_title'
                        )
                    })
                        .innerJoin(TransactionEntityTable, eq(TransactionEntryEntityTable.transactionId, TransactionEntityTable.id))
                        .innerJoin(AccountEntityTable, eq(TransactionEntryEntityTable.accountId, AccountEntityTable.id))
                        .innerJoin(InstrumentEntityTable, eq(AccountEntityTable.instrumentId, InstrumentEntityTable.id))
                        .leftJoin(CategoryEntityTable, eq(TransactionEntryEntityTable.categoryId, CategoryEntityTable.id))
                        .leftJoin(DefaultCategoryTranslationEntityTable, buildCategoryTranslationJoinCondition(language))
                        .where(
                            and(
                                buildStatisticsWhere(filters),
                                transactionFilters.buildCategorizableEntryCondition(),
                                transactionFilters.buildCategorizableTypeCondition(null),
                                transactionFilters.buildNonDebtAccountCondition(),
                                buildTitleMatchCondition(trimmedQuery)
                            )
                        )
                        .groupBy(TransactionEntityTable.id, AccountEntityTable.id)
                        .orderBy(desc(TransactionEntityTable.operatedAt), desc(TransactionEntityTable.id))
                        .limit(limit);
                });
            }),

            getNettedRefundsQuery: (filters: TransactionFilterInterface, defaultInstrumentId: number) =>
                Db.query(db => {
                    const refundEntry = alias(TransactionEntryEntityTable, 'netted_refund_entry');
                    const refundTransaction = alias(TransactionEntityTable, 'refund_transaction');
                    const refundOperatedCondition = buildOperatedWithinCondition(refundTransaction.operatedAt, filters.date);
                    const purchaseOperatedCondition = buildOperatedWithinCondition(TransactionEntityTable.operatedAt, filters.date);
                    const allNettedRefundTransactionIds = db
                        .select({ transactionId: refundEntry.transactionId })
                        .from(refundEntry)
                        .innerJoin(refundTransaction, eq(refundEntry.originalTransactionId, refundTransaction.id))
                        .where(and(eq(refundEntry.type, TransactionEntryTypeEnum.DEBIT), isNull(refundEntry.deletedAt)));
                    const refundPeriodTransactionIds = isDefined(refundOperatedCondition)
                        ? db
                              .select({ transactionId: refundEntry.transactionId })
                              .from(refundEntry)
                              .innerJoin(refundTransaction, eq(refundEntry.originalTransactionId, refundTransaction.id))
                              .where(
                                  and(
                                      eq(refundEntry.type, TransactionEntryTypeEnum.DEBIT),
                                      isNull(refundEntry.deletedAt),
                                      refundOperatedCondition
                                  )
                              )
                        : null;

                    return db
                        .select({
                            amount: sql<number>`COALESCE(SUM(${buildEntryBaseValueSql(defaultInstrumentId)} - ${buildRefundAdjustedCreditBaseAmountSql(defaultInstrumentId)}), 0)`.as(
                                'amount'
                            ),
                            purchasedAt: sql<number | null>`MAX(${TransactionEntityTable.operatedAt})`.as('purchased_at')
                        })
                        .from(TransactionEntryEntityTable)
                        .innerJoin(TransactionEntityTable, eq(TransactionEntryEntityTable.transactionId, TransactionEntityTable.id))
                        .innerJoin(AccountEntityTable, eq(TransactionEntryEntityTable.accountId, AccountEntityTable.id))
                        .where(
                            and(
                                buildExpenseBreakdownWhere({ ...filters, date: null }),
                                eq(TransactionEntityTable.consolidationType, TransactionConsolidationTypeEnum.REFUND),
                                eq(TransactionEntryEntityTable.type, TransactionEntryTypeEnum.CREDIT),
                                ...(isDefined(filters.categoryIds)
                                    ? [
                                          isNotEmptyArray(filters.categoryIds)
                                              ? inArray(TransactionEntryEntityTable.categoryId, filters.categoryIds)
                                              : isNull(TransactionEntryEntityTable.categoryId)
                                      ]
                                    : []),
                                inArray(TransactionEntityTable.id, allNettedRefundTransactionIds),
                                ...(isDefined(purchaseOperatedCondition) && isDefined(refundPeriodTransactionIds)
                                    ? [or(purchaseOperatedCondition, inArray(TransactionEntityTable.id, refundPeriodTransactionIds))]
                                    : [])
                            )
                        );
                }),

            getIncomeTransactionsQuery: (filters: TransactionFilterInterface) =>
                Db.query(db =>
                    buildSpendingTransactionIdsQuery(
                        db,
                        transactionFilters.buildFilterWhere(filters),
                        TransactionTypeEnum.INCOME,
                        filters.categoryIds
                    )
                ),

            getExpenseTransactionsQuery: (filters: TransactionFilterInterface) =>
                Db.query(db =>
                    buildSpendingTransactionIdsQuery(
                        db,
                        transactionFilters.buildFilterWhere(filters),
                        TransactionTypeEnum.EXPENSE,
                        filters.categoryIds
                    )
                )
        };
    })
}) {
    static readonly layer = Layer.effect(StatisticsRepository, StatisticsRepository.make);
}
