/* eslint-disable max-lines -- File owns the single multi-stage statistics SQL aggregation pipeline that must stay together */
import { SQL, and, desc, eq, getTableColumns, gt, gte, inArray, isNotNull, isNull, lte, ne, notInArray, or, sql } from 'drizzle-orm';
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
import { SpendingKindEnum } from '../../finance-query/enum/spending-kind.enum';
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
import { StatisticsDrillDownKindEnum } from '../enum/statistics-drill-down-kind.enum';
import { StatisticsFilterInterface } from '../interface/statistics-filter.interface';

import type { DateRangeInterface } from '../../@generic/interface/date-range.interface';
import type { DB } from '../../@generic/type/db.type';
import type { StatisticsDrillDownQueryInterface } from '../interface/statistics-drill-down-query.interface';
import type { StatisticsDrillDownTrendQueryInterface } from '../interface/statistics-drill-down-trend-query.interface';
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

        const buildConfirmedEntryValueSql = (defaultInstrumentId: number, entryAlias: string, accountAlias: string) =>
            sql<number>`CASE
                WHEN ${sql.raw(accountAlias)}.instrument_id = ${defaultInstrumentId} THEN ${sql.raw(entryAlias)}.amount
                WHEN ${sql.raw(entryAlias)}.base_instrument_id = ${defaultInstrumentId}
                     AND ${sql.raw(entryAlias)}.base_exchange_rate > 0 THEN ${sql.raw(entryAlias)}.base_amount
            END`;

        const buildRelatedValueSql = (defaultInstrumentId: number, entryAlias: string, accountAlias: string, asOf?: Date) =>
            isDefined(asOf)
                ? buildConfirmedEntryValueSql(defaultInstrumentId, entryAlias, accountAlias)
                : buildCorrelatedEntryBaseValueSql(defaultInstrumentId, entryAlias, accountAlias);

        const buildLedgerValueSql = (defaultInstrumentId: number, asOf?: Date) =>
            isDefined(asOf)
                ? roundToMinorUnitSql(buildConfirmedEntryValueSql(defaultInstrumentId, 'transaction_entries', 'accounts'))
                : buildEntryBaseValueSql(defaultInstrumentId);

        const buildRefundCutoffSql = (entryAlias: string, asOf?: Date) => {
            if (!isDefined(asOf)) {
                return sql.empty();
            }

            const refund = alias(TransactionEntityTable, 'posted_refund');

            return sql`AND EXISTS (
                SELECT 1 FROM transactions posted_refund
                WHERE posted_refund.id = ${sql.raw(entryAlias)}.original_transaction_id
                  AND ${lte(refund.operatedAt, asOf)}
            )`;
        };

        const buildRefundTotalBaseAmountSql = (defaultInstrumentId: number, asOf?: Date) =>
            sql<number>`COALESCE((
            SELECT SUM(${buildRelatedValueSql(defaultInstrumentId, 'refund_entry', 'refund_account', asOf)})
            FROM transaction_entries refund_entry
            INNER JOIN accounts refund_account ON refund_account.id = refund_entry.account_id
            WHERE refund_entry.transaction_id = ${TransactionEntryEntityTable.transactionId}
              AND refund_entry.original_transaction_id IS NOT NULL
              AND refund_entry.deleted_at IS NULL
              AND refund_entry.type = ${TransactionEntryTypeEnum.DEBIT}
              ${buildRefundCutoffSql('refund_entry', asOf)}
        ), 0)`;

        const buildRefundAdjustedCreditBaseAmountSql = (defaultInstrumentId: number, asOf?: Date) => {
            const creditValueSql = roundToMinorUnitSql(buildRelatedValueSql(defaultInstrumentId, 'ledger_credit', 'ledger_account', asOf));
            const refundTotal = buildRefundTotalBaseAmountSql(defaultInstrumentId, asOf);
            const precedingCreditSql = sql`COALESCE(SUM(CASE WHEN ledger_credit.id < ${TransactionEntryEntityTable.id} THEN ${creditValueSql} END), 0)`;
            const allocateNetSql = (cumulativeCreditSql: SQL) =>
                roundToMinorUnitSql(
                    sql`${cumulativeCreditSql} - ${refundTotal} * (${cumulativeCreditSql}) * 1.0 / NULLIF(SUM(${creditValueSql}), 0)`
                );
            const net = sql`${allocateNetSql(sql`${precedingCreditSql} + ${buildLedgerValueSql(defaultInstrumentId, asOf)}`)} - ${allocateNetSql(precedingCreditSql)}`;
            const allocation = isDefined(asOf)
                ? sql`CASE WHEN SUM(${creditValueSql}) = 0 AND ${roundToMinorUnitSql(refundTotal)} = 0 THEN 0 ELSE ${net} END`
                : net;

            return sql<number>`(
            SELECT ${allocation}
            FROM transaction_entries ledger_credit
            INNER JOIN accounts ledger_account ON ledger_account.id = ledger_credit.account_id
            WHERE ledger_credit.transaction_id = ${TransactionEntryEntityTable.transactionId}
              AND ledger_credit.original_transaction_id IS NULL
              AND ledger_credit.deleted_at IS NULL
              AND ledger_credit.type = ${TransactionEntryTypeEnum.CREDIT}
        )`;
        };

        const buildRefundAwareBaseAmountSql = (defaultInstrumentId: number, asOf?: Date) =>
            sql<number>`COALESCE(SUM(CASE
            WHEN ${TransactionEntityTable.consolidationType} = ${TransactionConsolidationTypeEnum.REFUND}
                 AND ${TransactionEntryEntityTable.type} = ${TransactionEntryTypeEnum.CREDIT}
            THEN ${buildRefundAdjustedCreditBaseAmountSql(defaultInstrumentId, asOf)}
            ELSE ${buildLedgerValueSql(defaultInstrumentId, asOf)}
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

        const buildCategoryBreakdownQuery = (db: DB, amountSql: SQL<number>, language: LanguageEnum, where: SQL | undefined) => {
            const categoryTitleSql = sql<string>`COALESCE(${DefaultCategoryTranslationEntityTable.title}, ${CategoryEntityTable.title})`;

            return buildBreakdownQuery(
                db,
                {
                    category: { ...getTableColumns(CategoryEntityTable), title: categoryTitleSql.as('title') },
                    hasDebtPayments: sql<number>`MAX(NOT (${transactionFilters.buildNonInstallmentDebtPaymentCondition()}))`
                        .mapWith(Boolean)
                        .as('has_debt_payments')
                },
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

        const merchantTitleSql = sql<string>`COALESCE(NULLIF(${TransactionEntityTable.title}, ''), ${TransactionEntityTable.comment})`;

        const buildAccountBreakdownQuery = (db: DB, defaultInstrumentId: number, where: SQL | undefined) => {
            const amountSql = buildRefundAwareBaseAmountSql(defaultInstrumentId);

            return buildBreakdownQuery(db, { account: { id: AccountEntityTable.id, title: AccountEntityTable.title } }, amountSql)
                .where(where)
                .groupBy(AccountEntityTable.id)
                .having(ne(amountSql, 0))
                .orderBy(desc(amountSql));
        };

        const escapeLikePattern = (value: string) => value.replaceAll(/[\\%_]/gu, match => `\\${match}`);

        const buildAsciiTitleMatchCondition = (titleQuery: string) => {
            const pattern = `%${escapeLikePattern(titleQuery)}%`;

            return or(
                sql`${TransactionEntityTable.title} LIKE ${pattern} ESCAPE '\\'`,
                sql`${TransactionEntityTable.comment} LIKE ${pattern} ESCAPE '\\'`
            );
        };

        const buildSelectedCategoryEntryCondition = (filters: TransactionFilterInterface) =>
            and(...(isNotEmptyArray(filters.categoryIds) ? [inArray(TransactionEntryEntityTable.categoryId, filters.categoryIds)] : []));

        const buildIncomeBreakdownWhere = (filters: TransactionFilterInterface) =>
            and(
                transactionFilters.buildFilterWhere(filters),
                eq(TransactionEntityTable.type, TransactionTypeEnum.INCOME),
                transactionFilters.buildPrimaryLedgerEntryCondition(),
                transactionFilters.buildNonDebtAccountCondition(),
                buildSpendingEntryCondition(),
                buildSelectedCategoryEntryCondition(filters)
            );

        const buildStatisticsWhere = (filters: TransactionFilterInterface) => {
            const baseWhere = transactionFilters.buildFilterWhere(filters);

            return and(
                baseWhere,
                ne(TransactionEntityTable.type, TransactionTypeEnum.ADJUSTMENT),
                buildSpendingEntryCondition(),
                buildSelectedCategoryEntryCondition(filters)
            );
        };

        const buildExpenseBreakdownWhere = (filters: TransactionFilterInterface, extraCondition?: SQL) =>
            and(
                buildStatisticsWhere(filters),
                transactionFilters.buildExpenseAnalyticsEntryCondition(),
                transactionFilters.buildPrimaryLedgerEntryCondition(),
                transactionFilters.buildNonDebtAccountCondition(),
                extraCondition
            );

        const buildDrillDownWhere = ({
            kind,
            entityId,
            type,
            filters
        }: Pick<StatisticsDrillDownQueryInterface, 'kind' | 'entityId' | 'type' | 'filters'>) => {
            const isIncome = type === TransactionTypeEnum.INCOME;
            const isCategory = kind === StatisticsDrillDownKindEnum.CATEGORY;
            const baseFilters: TransactionFilterInterface = isCategory ? { ...filters, categoryIds: null } : { ...filters, tagIds: null };

            if (isIncome) {
                const incomeWhere = buildIncomeBreakdownWhere(baseFilters);

                return isCategory ? and(incomeWhere, eq(TransactionEntryEntityTable.categoryId, entityId)) : incomeWhere;
            }

            return isCategory
                ? buildExpenseBreakdownWhere(baseFilters, eq(TransactionEntryEntityTable.categoryId, entityId))
                : buildExpenseBreakdownWhere(
                      baseFilters,
                      or(ne(TransactionEntityTable.type, TransactionTypeEnum.TRANSFER), isNotNull(TransactionTagsEntityTable.tagId))
                  );
        };

        const buildDrillDownQuery = <TSelection extends SelectedFields>(
            db: DB,
            selectFields: TSelection,
            query: StatisticsDrillDownQueryInterface,
            bucketSql: SQL<number> | null
        ) => {
            const amountSql = buildRefundAwareBaseAmountSql(query.defaultInstrumentId);
            const where = buildDrillDownWhere(query);
            const base = buildBreakdownQuery(db, selectFields, amountSql).$dynamic();
            const joined =
                query.kind === StatisticsDrillDownKindEnum.TAG
                    ? base.innerJoin(
                          TransactionTagsEntityTable,
                          and(
                              eq(TransactionEntityTable.id, TransactionTagsEntityTable.transactionId),
                              eq(TransactionTagsEntityTable.tagId, query.entityId)
                          )
                      )
                    : base;
            const filtered = joined.where(where);

            return (isDefined(bucketSql) ? filtered.groupBy(bucketSql) : filtered).having(ne(amountSql, 0));
        };

        const buildVisibleNonDebtEntryCondition = (type: TransactionEntryTypeEnum) =>
            sql`
            ${TransactionEntryEntityTable.type} = ${type}
            AND ${TransactionEntityTable.type} != ${TransactionTypeEnum.TRANSFER}
            AND ${TransactionEntityTable.type} != ${TransactionTypeEnum.DEBT}
            AND ${transactionFilters.buildNonDebtAccountCondition()}
        `;

        const incomeEntry = sql`(${buildVisibleNonDebtEntryCondition(TransactionEntryTypeEnum.DEBIT)}
            AND ${TransactionEntityTable.consolidationType} IS NOT ${TransactionConsolidationTypeEnum.REFUND})`;
        const refundedCredit = sql`(${TransactionEntityTable.consolidationType} = ${TransactionConsolidationTypeEnum.REFUND}
            AND ${TransactionEntryEntityTable.type} = ${TransactionEntryTypeEnum.CREDIT}
            AND ${transactionFilters.buildNonDebtAccountCondition()})`;
        const expenseEntry = sql`((${TransactionEntryEntityTable.type} = ${TransactionEntryTypeEnum.FEE}
            AND ${transactionFilters.buildNonDebtAccountCondition()})
            OR (${buildVisibleNonDebtEntryCondition(TransactionEntryTypeEnum.CREDIT)}))`;

        const buildIncomeEntryValueSql = (defaultInstrumentId: number, asOf?: Date) =>
            sql<number>`CASE WHEN ${incomeEntry} THEN ${buildLedgerValueSql(defaultInstrumentId, asOf)} ELSE 0 END`;

        const buildExpenseEntryValueSql = (defaultInstrumentId: number, asOf?: Date) =>
            sql<number>`CASE
            WHEN ${refundedCredit} THEN ${buildRefundAdjustedCreditBaseAmountSql(defaultInstrumentId, asOf)}
            WHEN ${expenseEntry} THEN ${buildLedgerValueSql(defaultInstrumentId, asOf)}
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

        const buildPeriodConditionalSumSql = (condition: SQL | undefined, valueSql: SQL<number>) =>
            sql<number>`COALESCE(SUM(CASE WHEN ${condition} THEN ${valueSql} ELSE 0 END), 0)`;

        const buildRunwayDriverFields = (monthSql: SQL<string>, amountSql: SQL<number>) => ({
            month: monthSql.as('month'),
            amount: amountSql.as('amount')
        });

        const buildStatisticsLedgerWhere = (filters: TransactionFilterInterface, extraCondition?: SQL) =>
            and(buildStatisticsWhere(filters), transactionFilters.buildPrimaryLedgerEntryCondition(), extraCondition);

        const buildPeriodComparisonQuery = (
            db: DB,
            fields: Record<'currentIncome' | 'currentExpense' | 'previousIncome' | 'previousExpense', SQL.Aliased<number>>,
            filters: TransactionFilterInterface
        ) =>
            db
                .select(fields)
                .from(TransactionEntryEntityTable)
                .innerJoin(TransactionEntityTable, eq(TransactionEntryEntityTable.transactionId, TransactionEntityTable.id))
                .innerJoin(AccountEntityTable, eq(TransactionEntryEntityTable.accountId, AccountEntityTable.id))
                .where(buildStatisticsLedgerWhere(filters));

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

        const buildFinanceEntryFields = (defaultInstrumentId: number, asOf?: Date) => {
            const missingRefundRate = sql<number>`CASE
                WHEN ${refundedCredit}
                THEN EXISTS (
                    SELECT 1 FROM transaction_entries related
                    INNER JOIN accounts related_account ON related_account.id = related.account_id
                    WHERE related.transaction_id = ${TransactionEntryEntityTable.transactionId}
                      AND related.deleted_at IS NULL
                      AND ((related.original_transaction_id IS NULL AND related.type = ${TransactionEntryTypeEnum.CREDIT})
                        OR (related.original_transaction_id IS NOT NULL AND related.type = ${TransactionEntryTypeEnum.DEBIT}
                            ${buildRefundCutoffSql('related', asOf)}))
                      AND ${buildRelatedValueSql(defaultInstrumentId, 'related', 'related_account', asOf)} IS NULL
                ) ELSE 0 END`;

            return {
                income: buildIncomeEntryValueSql(defaultInstrumentId, asOf).as('income'),
                expense: buildExpenseEntryValueSql(defaultInstrumentId, asOf).as('expense'),
                missingRefundRate: missingRefundRate.as('missing_refund_rate')
            };
        };

        const buildFinanceEntries = (db: DB, where: SQL | undefined, fields: SelectedFields) => {
            const entries = buildLedgerEntriesQuery(db, fields)
                .innerJoin(TransactionEntityTable, eq(TransactionEntryEntityTable.transactionId, TransactionEntityTable.id))
                .innerJoin(AccountEntityTable, eq(TransactionEntryEntityTable.accountId, AccountEntityTable.id))
                .where(where);

            return sql`(WITH valued_entries AS MATERIALIZED (${entries.getSQL()}) SELECT * FROM valued_entries)`;
        };

        const financeFields = {
            income: sql<number>`COALESCE(SUM(income), 0)`,
            expense: sql<number>`COALESCE(SUM(expense), 0)`,
            incomeComplete: sql<boolean>`COUNT(income) = COUNT(*)`.mapWith(Boolean),
            expenseComplete: sql<boolean>`COUNT(expense) = COUNT(*) AND COALESCE(MAX(missing_refund_rate), 0) = 0`.mapWith(Boolean)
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

            getFinanceTotalsQuery: (filters: TransactionFilterInterface, defaultInstrumentId: number, asOf?: Date) =>
                Db.query(db => {
                    const entries = buildFinanceEntries(db, buildStatisticsLedgerWhere(filters), {
                        ...buildFinanceEntryFields(defaultInstrumentId, asOf),
                        active: sql`${incomeEntry} OR ${refundedCredit} OR ${expenseEntry}`.as('active')
                    });

                    return db.select({ ...financeFields, hasActivity: sql`COALESCE(MAX(active), 0)`.mapWith(Boolean) }).from(entries);
                }),

            getLargestPurchaseQuery: (filters: TransactionFilterInterface, defaultInstrumentId: number, asOf?: Date) =>
                Db.query(db => {
                    const where = buildExpenseBreakdownWhere(filters, eq(TransactionEntityTable.type, TransactionTypeEnum.EXPENSE));
                    const entries = buildFinanceEntries(db, where, {
                        ...buildFinanceEntryFields(defaultInstrumentId, asOf),
                        title: merchantTitleSql.as('merchant_title'),
                        transactionId: TransactionEntryEntityTable.transactionId,
                        operatedAt: TransactionEntityTable.operatedAt
                    });
                    const transactionId = sql<number>`transaction_id`;
                    const operatedAt = sql`operated_at`.mapWith(TransactionEntityTable.operatedAt);
                    const { expense: amount, expenseComplete: isValued } = financeFields;

                    return db
                        .select({ title: sql<string>`merchant_title`, operatedAt, amount, isValued })
                        .from(entries)
                        .groupBy(transactionId)
                        .having(or(gt(amount, 0), sql`NOT (${isValued})`))
                        .orderBy(isValued, desc(amount), desc(operatedAt), desc(transactionId))
                        .limit(1);
                }),

            getFinanceMerchantsQuery: (kind: SpendingKindEnum, filters: TransactionFilterInterface, defaultInstrumentId: number) =>
                Db.query(db => {
                    const isExpense = kind === SpendingKindEnum.EXPENSE;
                    const where = isExpense ? buildExpenseBreakdownWhere(filters) : buildIncomeBreakdownWhere(filters);
                    const entries = buildFinanceEntries(db, where, {
                        ...buildFinanceEntryFields(defaultInstrumentId),
                        title: merchantTitleSql.as('merchant_title'),
                        transactionId: TransactionEntryEntityTable.transactionId
                    });
                    const title = sql<string>`merchant_title`;
                    const amount = isExpense ? financeFields.expense : financeFields.income;
                    const isValued = isExpense ? financeFields.expenseComplete : financeFields.incomeComplete;

                    return db
                        .select({ title, amount, isValued, transactionCount: sql<number>`COUNT(DISTINCT transaction_id)` })
                        .from(entries)
                        .groupBy(title)
                        .orderBy(desc(amount));
                }),

            getFinanceRunwayMonthsQuery: (filters: TransactionFilterInterface, months: number, isCryptoIncluded: boolean) =>
                Db.query(db =>
                    db
                        .selectDistinct({ month: buildRunwayMonthSql() })
                        .from(TransactionEntryEntityTable)
                        .innerJoin(TransactionEntityTable, eq(TransactionEntryEntityTable.transactionId, TransactionEntityTable.id))
                        .innerJoin(AccountEntityTable, eq(TransactionEntryEntityTable.accountId, AccountEntityTable.id))
                        .where(buildRunwayWhere(filters, months, isCryptoIncluded))
                ),

            getFinanceRunwaySeriesQuery: (
                filters: TransactionFilterInterface,
                defaultInstrumentId: number,
                months: number,
                isCryptoIncluded: boolean
            ) =>
                Db.query(db => {
                    const where = buildRunwayWhere(filters, months, isCryptoIncluded);
                    const month = sql<string>`month`;

                    return db
                        .select({ month, ...financeFields })
                        .from(
                            buildFinanceEntries(db, where, {
                                ...buildFinanceEntryFields(defaultInstrumentId),
                                month: buildRunwayMonthSql().as('month')
                            })
                        )
                        .groupBy(month)
                        .orderBy(month);
                }),

            getTotalIncomeAndExpenseQuery: (filters: TransactionFilterInterface, defaultInstrumentId: number) =>
                Db.query(db =>
                    buildLedgerEntriesQuery(db, buildIncomeExpenseFields(defaultInstrumentId))
                        .innerJoin(TransactionEntityTable, eq(TransactionEntryEntityTable.transactionId, TransactionEntityTable.id))
                        .innerJoin(AccountEntityTable, eq(TransactionEntryEntityTable.accountId, AccountEntityTable.id))
                        .where(buildStatisticsLedgerWhere(filters))
                ),

            getPeriodComparisonIncomeAndExpenseQuery: (
                currentFilters: TransactionFilterInterface,
                previousRange: DateRangeInterface | null,
                defaultInstrumentId: number
            ) =>
                Db.query(db => {
                    const currentFrom = currentFilters.date?.from;
                    const currentTo = currentFilters.date?.to;
                    const previousFrom = previousRange?.from;
                    const previousTo = previousRange?.to;

                    if (!isDefined(currentFrom) || !isDefined(currentTo) || !isDefined(previousFrom) || !isDefined(previousTo)) {
                        return buildPeriodComparisonQuery(
                            db,
                            {
                                currentIncome: buildIncomeTotalSql(defaultInstrumentId).as('current_income'),
                                currentExpense: buildExpenseTotalSql(defaultInstrumentId).as('current_expense'),
                                previousIncome: sql<number>`0`.mapWith(Number).as('previous_income'),
                                previousExpense: sql<number>`0`.mapWith(Number).as('previous_expense')
                            },
                            currentFilters
                        );
                    }

                    const combinedFilters: TransactionFilterInterface = {
                        ...currentFilters,
                        date: {
                            from: previousFrom.getTime() <= currentFrom.getTime() ? previousFrom : currentFrom,
                            to: currentTo.getTime() >= previousTo.getTime() ? currentTo : previousTo
                        }
                    };
                    const currentCondition = and(
                        gte(TransactionEntityTable.operatedAt, currentFrom),
                        lte(TransactionEntityTable.operatedAt, currentTo)
                    );
                    const previousCondition = and(
                        gte(TransactionEntityTable.operatedAt, previousFrom),
                        lte(TransactionEntityTable.operatedAt, previousTo)
                    );
                    const incomeValueSql = buildIncomeEntryValueSql(defaultInstrumentId);
                    const expenseValueSql = buildExpenseEntryValueSql(defaultInstrumentId);

                    return buildPeriodComparisonQuery(
                        db,
                        {
                            currentIncome: buildPeriodConditionalSumSql(currentCondition, incomeValueSql).as('current_income'),
                            currentExpense: buildPeriodConditionalSumSql(currentCondition, expenseValueSql).as('current_expense'),
                            previousIncome: buildPeriodConditionalSumSql(previousCondition, incomeValueSql).as('previous_income'),
                            previousExpense: buildPeriodConditionalSumSql(previousCondition, expenseValueSql).as('previous_expense')
                        },
                        combinedFilters
                    );
                }),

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

            getIncomeByCategoryQuery: (
                filters: TransactionFilterInterface,
                defaultInstrumentId: number,
                language: LanguageEnum,
                asOf?: Date
            ) =>
                Db.query(db =>
                    buildCategoryBreakdownQuery(
                        db,
                        buildRefundAwareBaseAmountSql(defaultInstrumentId, asOf),
                        language,
                        buildIncomeBreakdownWhere(filters)
                    )
                ),

            getExpenseByCategoryQuery: (
                filters: TransactionFilterInterface,
                defaultInstrumentId: number,
                language: LanguageEnum,
                asOf?: Date
            ) =>
                Db.query(db =>
                    buildCategoryBreakdownQuery(
                        db,
                        buildRefundAwareBaseAmountSql(defaultInstrumentId, asOf),
                        language,
                        buildExpenseBreakdownWhere(filters)
                    )
                ),

            getIncomeByTagQuery: (filters: TransactionFilterInterface, defaultInstrumentId: number) =>
                Db.query(db => buildTagBreakdownQuery(db, defaultInstrumentId, buildIncomeBreakdownWhere(filters))),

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

            getIncomeByAccountQuery: (filters: TransactionFilterInterface, defaultInstrumentId: number) =>
                Db.query(db => buildAccountBreakdownQuery(db, defaultInstrumentId, buildIncomeBreakdownWhere(filters))),

            getExpenseByAccountQuery: (filters: TransactionFilterInterface, defaultInstrumentId: number) =>
                Db.query(db => buildAccountBreakdownQuery(db, defaultInstrumentId, buildExpenseBreakdownWhere(filters))),

            getDrillDownSummaryQuery: (query: StatisticsDrillDownQueryInterface) =>
                Db.query(db => buildDrillDownQuery(db, {}, query, null)),

            getDrillDownTrendQuery: (query: StatisticsDrillDownTrendQueryInterface) => {
                if (!isNotEmptyArray(query.buckets)) {
                    return Effect.succeed([]);
                }

                const [firstBucket] = query.buckets;
                const from = query.buckets.reduce(
                    (earliest, bucket) => (bucket.from.getTime() < earliest.getTime() ? bucket.from : earliest),
                    firstBucket.from
                );
                const to = query.buckets.reduce(
                    (latest, bucket) => (bucket.to.getTime() > latest.getTime() ? bucket.to : latest),
                    firstBucket.to
                );
                const bucketSql = sql<number>`CASE ${sql.join(
                    query.buckets.map(
                        (bucket, index) =>
                            sql`WHEN ${and(gte(TransactionEntityTable.operatedAt, bucket.from), lte(TransactionEntityTable.operatedAt, bucket.to))} THEN ${index}`
                    ),
                    sql` `
                )} ELSE -1 END`;
                const trendQuery: StatisticsDrillDownQueryInterface = { ...query, filters: { ...query.filters, date: { from, to } } };

                return Db.query(db => buildDrillDownQuery(db, { bucket: bucketSql.as('bucket') }, trendQuery, bucketSql));
            },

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

                const isAsciiQuery = /^\p{ASCII}*$/u.test(trimmedQuery);
                const needle = trimmedQuery.toLowerCase();
                const matchesTitleNeedle = (row: { readonly title: string | null; readonly comment: string | null }) =>
                    [row.title, row.comment].some(text => isNotEmptyString(text) && text.toLowerCase().includes(needle));
                const baseWhere = and(
                    buildStatisticsWhere(filters),
                    transactionFilters.buildCategorizableEntryCondition(),
                    transactionFilters.buildCategorizableTypeCondition(null),
                    transactionFilters.buildNonDebtAccountCondition()
                );

                const queryDetails = (matchedIds: number[] | null) =>
                    Db.query(db => {
                        const categoryTitleSql = sql<
                            string | null
                        >`COALESCE(${DefaultCategoryTranslationEntityTable.title}, ${CategoryEntityTable.title})`;

                        return buildLedgerEntriesQuery(db, {
                            transactionId: TransactionEntityTable.id,
                            type: TransactionEntityTable.type,
                            title: TransactionEntityTable.title,
                            comment: TransactionEntityTable.comment,
                            operatedAt: TransactionEntityTable.operatedAt,
                            amount: sql<number>`SUM(${TransactionEntryEntityTable.amount})`.as('amount'),
                            baseAmount: sql<number | null>`CASE WHEN COUNT(${buildEntryBaseValueSql(defaultInstrumentId)}) = COUNT(*)
                                THEN SUM(${buildEntryBaseValueSql(defaultInstrumentId)}) END`.as('base_amount'),
                            instrumentId: InstrumentEntityTable.id,
                            instrumentCode: InstrumentEntityTable.code,
                            instrumentSymbol: InstrumentEntityTable.symbol,
                            instrumentType: InstrumentEntityTable.type,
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
                                    baseWhere,
                                    isDefined(matchedIds)
                                        ? inArray(TransactionEntityTable.id, matchedIds.slice(0, limit))
                                        : buildAsciiTitleMatchCondition(trimmedQuery)
                                )
                            )
                            .groupBy(TransactionEntityTable.id, AccountEntityTable.id)
                            .orderBy(desc(TransactionEntityTable.operatedAt), desc(TransactionEntityTable.id))
                            .limit(limit);
                    });

                if (isAsciiQuery) {
                    return yield* queryDetails(null);
                }

                return yield* Db.transaction(
                    Effect.gen(function* () {
                        const candidates = yield* Db.query(db =>
                            buildLedgerEntriesQuery(db, {
                                transactionId: TransactionEntityTable.id,
                                title: TransactionEntityTable.title,
                                comment: TransactionEntityTable.comment
                            })
                                .innerJoin(TransactionEntityTable, eq(TransactionEntryEntityTable.transactionId, TransactionEntityTable.id))
                                .innerJoin(AccountEntityTable, eq(TransactionEntryEntityTable.accountId, AccountEntityTable.id))
                                .where(baseWhere)
                                .groupBy(TransactionEntityTable.id, AccountEntityTable.id)
                                .orderBy(desc(TransactionEntityTable.operatedAt), desc(TransactionEntityTable.id))
                        );
                        const matchedTransactionIds = [...new Set(candidates.filter(matchesTitleNeedle).map(row => row.transactionId))];

                        if (!isNotEmptyArray(matchedTransactionIds)) {
                            return [];
                        }

                        return (yield* queryDetails(matchedTransactionIds)).filter(matchesTitleNeedle);
                    })
                );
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
