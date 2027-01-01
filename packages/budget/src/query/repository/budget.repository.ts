import {
    AccountDebtTypeEnum,
    AccountTypeEnum,
    AccountEntityTable,
    DebtEventDirectionEnum,
    DebtEventEntityTable,
    transactionFilters,
    BudgetEntityTable,
    BudgetKindEnum,
    Db,
    ExchangeRateEntityTable,
    TransactionConsolidationTypeEnum,
    TransactionEntityTable,
    TransactionEntryEntityTable,
    TransactionEntryTypeEnum,
    TransactionTagsEntityTable,
    TransactionTypeEnum,
    buildDuplicateAccountSql,
    buildHouseholdOwnershipSql,
    buildIsSharedSql,
    isOwnRow,
    SyncRecordTypeEnum,
    YieldKindEnum,
    buildSpendingEntryCondition
} from '@budgie/contracts';
import { startOfDay } from 'date-fns/startOfDay';
import { and, asc, between, desc, eq, gte, isNull, min, ne, not, notInArray, or, sql } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined } from '@rnw-community/shared';

import type { BudgetEntityInterface, BudgetCreateEntityInterface, BudgetUpdateEntityInterface, DB } from '@budgie/contracts';
import type { SQL } from 'drizzle-orm';
import type { SelectedFields } from 'drizzle-orm/sqlite-core';

export class BudgetRepository extends Context.Service<BudgetRepository>()('@budgie/budget/BudgetRepository', {
    make: Effect.sync(() => {
        const buildIsSharedBudgetSql = (budgetId: number | null) =>
            sql`EXISTS (SELECT 1 FROM ${BudgetEntityTable} WHERE ${BudgetEntityTable.id} = ${budgetId} AND ${buildIsSharedSql(BudgetEntityTable)})`;

        const buildLineScopeSql = (alias: string, budgetId: number | null) =>
            sql`(NOT ${buildIsSharedBudgetSql(budgetId)} OR ${sql.identifier(alias)}.account_id IN (
                SELECT ${AccountEntityTable.id} FROM ${AccountEntityTable} WHERE ${buildIsSharedSql(AccountEntityTable)}
            ))`;

        const buildRefundAdjustedAmountSql = (budgetId: number | null) =>
            sql<number>`CASE
        WHEN ${TransactionEntityTable.consolidationType} = ${TransactionConsolidationTypeEnum.REFUND}
        THEN ${TransactionEntryEntityTable.amount} - (
            COALESCE((
                SELECT SUM(refund_entry.amount)
                FROM transaction_entries refund_entry
                WHERE refund_entry.transaction_id = ${TransactionEntryEntityTable.transactionId}
                  AND refund_entry.original_transaction_id IS NOT NULL
                  AND refund_entry.deleted_at IS NULL
                  AND refund_entry.type = ${TransactionEntryTypeEnum.DEBIT}
                  AND ${buildLineScopeSql('refund_entry', budgetId)}
            ), 0)
            * ${TransactionEntryEntityTable.amount}
            / NULLIF(COALESCE((
                SELECT SUM(ledger_credit.amount)
                FROM transaction_entries ledger_credit
                WHERE ledger_credit.transaction_id = ${TransactionEntryEntityTable.transactionId}
                  AND ledger_credit.original_transaction_id IS NULL
                  AND ledger_credit.deleted_at IS NULL
                  AND ledger_credit.type = ${TransactionEntryTypeEnum.CREDIT}
                  AND ${buildLineScopeSql('ledger_credit', budgetId)}
            ), 0), 0)
        )
        ELSE ${TransactionEntryEntityTable.amount}
    END`;

        const buildSpentWhere = (periodStart: Date, nextPeriodStart: Date) =>
            and(
                transactionFilters.buildVisibleTransactionCondition(),
                transactionFilters.buildPrimaryLedgerEntryCondition(),
                transactionFilters.buildNonDebtAccountCondition(),
                transactionFilters.buildExpenseAnalyticsEntryCondition(),
                buildSpendingEntryCondition(),
                between(TransactionEntityTable.operatedAt, periodStart, new Date(nextPeriodStart.getTime() - 1))
            );

        const buildIncomeWhere = (periodStart: Date, nextPeriodStart: Date) =>
            and(
                transactionFilters.buildVisibleTransactionCondition(),
                transactionFilters.buildPrimaryLedgerEntryCondition(),
                transactionFilters.buildNonDebtAccountCondition(),
                buildSpendingEntryCondition(),
                eq(TransactionEntityTable.type, TransactionTypeEnum.INCOME),
                eq(TransactionEntryEntityTable.type, TransactionEntryTypeEnum.DEBIT),
                or(
                    isNull(TransactionEntityTable.consolidationType),
                    ne(TransactionEntityTable.consolidationType, TransactionConsolidationTypeEnum.REFUND)
                ),
                or(
                    isNull(TransactionEntityTable.yieldKind),
                    notInArray(TransactionEntityTable.yieldKind, [YieldKindEnum.STAKING, YieldKindEnum.EARN, YieldKindEnum.DISTRIBUTION])
                ),
                or(
                    isNull(TransactionEntityTable.yieldKind),
                    ne(TransactionEntityTable.yieldKind, YieldKindEnum.INTEREST),
                    ne(AccountEntityTable.type, AccountTypeEnum.DEPOSIT)
                ),
                between(TransactionEntityTable.operatedAt, periodStart, new Date(nextPeriodStart.getTime() - 1))
            );

        const buildEventWhere = (periodStart: Date, nextPeriodStart: Date, tagId: number) =>
            and(
                buildSpentWhere(periodStart, nextPeriodStart),
                sql`${TransactionEntityTable.id} IN (SELECT ${TransactionTagsEntityTable.transactionId} FROM ${TransactionTagsEntityTable} WHERE ${TransactionTagsEntityTable.tagId} = ${tagId})`
            );

        const buildScopeCondition = (budgetId: number | null) => sql`CASE
            WHEN ${buildIsSharedBudgetSql(budgetId)}
            THEN ${and(buildIsSharedSql(AccountEntityTable), not(buildDuplicateAccountSql(true)))}
            ELSE ${buildHouseholdOwnershipSql(SyncRecordTypeEnum.ACCOUNT)}
        END`;

        const buildEntryQuery = <TSelection extends SelectedFields>(
            db: DB,
            selectFields: TSelection,
            where: SQL | undefined,
            baseInstrumentId: number
        ) =>
            db
                .select({ ...selectFields, categoryId: TransactionEntryEntityTable.categoryId })
                .from(TransactionEntryEntityTable)
                .innerJoin(TransactionEntityTable, eq(TransactionEntryEntityTable.transactionId, TransactionEntityTable.id))
                .innerJoin(AccountEntityTable, eq(TransactionEntryEntityTable.accountId, AccountEntityTable.id))
                .leftJoin(
                    ExchangeRateEntityTable,
                    and(
                        eq(ExchangeRateEntityTable.baseInstrumentId, AccountEntityTable.instrumentId),
                        eq(ExchangeRateEntityTable.quoteInstrumentId, baseInstrumentId),
                        isNull(ExchangeRateEntityTable.deletedAt)
                    )
                )
                .where(where);

        const findEntries = (amountSql: SQL<number>, where: SQL | undefined, baseInstrumentId: number, budgetId: number | null = null) =>
            Db.query(db =>
                buildEntryQuery(
                    db,
                    {
                        amount: amountSql,
                        instrumentId: AccountEntityTable.instrumentId,
                        rate: ExchangeRateEntityTable.rate,
                        hasRate:
                            sql<boolean>`${AccountEntityTable.instrumentId} = ${baseInstrumentId} OR COALESCE(${ExchangeRateEntityTable.rate}, 0) > 0`.mapWith(
                                Boolean
                            ),
                        operatedAt: TransactionEntityTable.operatedAt,
                        transactionId: TransactionEntityTable.id,
                        entryId: TransactionEntryEntityTable.id
                    },
                    and(where, buildScopeCondition(budgetId)),
                    baseInstrumentId
                )
            );

        return {
            create: (input: BudgetCreateEntityInterface) =>
                Db.query(db => db.insert(BudgetEntityTable).values([input]).returning()).pipe(Effect.map(([budget]) => budget)),
            update: (id: number, input: BudgetUpdateEntityInterface) =>
                Db.query(db => db.update(BudgetEntityTable).set(input).where(eq(BudgetEntityTable.id, id)).returning()).pipe(
                    Effect.map(([budget]) => budget)
                ),
            findById: (id: number) => Db.query(db => db.query.BudgetEntityTable.findFirst({ where: { id, deletedAt: { isNull: true } } })),
            delete: (id: number) =>
                Db.query(db =>
                    db
                        .update(BudgetEntityTable)
                        .set({ deletedAt: new Date() })
                        .where(and(eq(BudgetEntityTable.id, id), isNull(BudgetEntityTable.deletedAt)))
                ),
            findMain: Db.query(db =>
                db.query.BudgetEntityTable.findFirst({
                    where: { deletedAt: { isNull: true }, kind: BudgetKindEnum.MAIN },
                    orderBy: budget => [desc(isOwnRow(budget)), desc(budget.updatedAt)]
                })
            ),
            findAllMain: Db.query(db =>
                db.query.BudgetEntityTable.findMany({
                    where: { deletedAt: { isNull: true }, kind: BudgetKindEnum.MAIN },
                    orderBy: { updatedAt: 'desc' }
                })
            ),
            findActiveEvents: (now: Date) =>
                Db.query(db =>
                    db
                        .select()
                        .from(BudgetEntityTable)
                        .where(
                            and(
                                isNull(BudgetEntityTable.deletedAt),
                                eq(BudgetEntityTable.kind, BudgetKindEnum.EVENT),
                                gte(BudgetEntityTable.endsAt, startOfDay(now))
                            )
                        )
                        .orderBy(asc(BudgetEntityTable.startsAt))
                ),
            findEvent: (id: number) =>
                Db.query(db =>
                    db.query.BudgetEntityTable.findFirst({
                        where: { id, deletedAt: { isNull: true }, kind: BudgetKindEnum.EVENT }
                    })
                ),
            findEarliestOperatedAt: Db.query(db =>
                db
                    .select({ earliest: min(TransactionEntityTable.operatedAt) })
                    .from(TransactionEntityTable)
                    .where(and(isOwnRow(TransactionEntityTable), isNull(TransactionEntityTable.deletedAt)))
            ).pipe(Effect.map(([row]) => row.earliest ?? null)),
            findBudgetSpentEntries: (periodStart: Date, nextPeriodStart: Date, baseInstrumentId: number, budgetId: number | null = null) =>
                findEntries(
                    buildRefundAdjustedAmountSql(budgetId),
                    buildSpentWhere(periodStart, nextPeriodStart),
                    baseInstrumentId,
                    budgetId
                ),
            findBudgetSpentByCategory: (
                periodStart: Date,
                nextPeriodStart: Date,
                baseInstrumentId: number,
                budgetId: number | null = null
            ) => {
                const amountSql = buildRefundAdjustedAmountSql(budgetId);
                const convertedAmountSql = sql<number>`CASE
                    WHEN ${AccountEntityTable.instrumentId} = ${baseInstrumentId} OR ${ExchangeRateEntityTable.rate} IS NULL
                    THEN ${amountSql}
                    ELSE CAST(FLOOR(((${amountSql}) * ${ExchangeRateEntityTable.rate}) + 0.5) AS INTEGER)
                END`;

                return Db.query(db =>
                    buildEntryQuery(
                        db,
                        { spent: sql<number>`COALESCE(SUM(${convertedAmountSql}), 0)`.as('spent') },
                        and(buildSpentWhere(periodStart, nextPeriodStart), buildScopeCondition(budgetId)),
                        baseInstrumentId
                    ).groupBy(TransactionEntryEntityTable.categoryId)
                ).pipe(
                    Effect.map(rows => ({
                        spentOverall: rows.reduce((total, row) => total + row.spent, 0),
                        spentByCategory: rows.flatMap(row =>
                            isDefined(row.categoryId) ? [{ categoryId: row.categoryId, spent: row.spent }] : []
                        )
                    }))
                );
            },
            findIncomeReceivedEntries: (
                periodStart: Date,
                nextPeriodStart: Date,
                baseInstrumentId: number,
                budgetId: number | null = null
            ) =>
                findEntries(
                    sql<number>`${TransactionEntryEntityTable.amount}`,
                    buildIncomeWhere(periodStart, nextPeriodStart),
                    baseInstrumentId,
                    budgetId
                ),
            findEventSpentEntries: (
                periodStart: Date,
                nextPeriodStart: Date,
                budget: Pick<BudgetEntityInterface, 'id' | 'instrumentId' | 'tagId'>
            ) =>
                isDefined(budget.tagId)
                    ? findEntries(
                          buildRefundAdjustedAmountSql(budget.id),
                          buildEventWhere(periodStart, nextPeriodStart, budget.tagId),
                          budget.instrumentId,
                          budget.id
                      )
                    : Effect.succeed([]),
            findInstallmentPayments: (periodStart: Date, nextPeriodStart: Date, budgetId: number | null = null) =>
                Db.query(db =>
                    db
                        .select({ transactionId: TransactionEntityTable.id, installmentAccountId: DebtEventEntityTable.debtAccountId })
                        .from(DebtEventEntityTable)
                        .innerJoin(TransactionEntityTable, eq(DebtEventEntityTable.transactionId, TransactionEntityTable.id))
                        .innerJoin(AccountEntityTable, eq(DebtEventEntityTable.debtAccountId, AccountEntityTable.id))
                        .where(
                            and(
                                eq(DebtEventEntityTable.direction, DebtEventDirectionEnum.CLOSE),
                                eq(AccountEntityTable.debtType, AccountDebtTypeEnum.INSTALLMENT),
                                isNull(DebtEventEntityTable.deletedAt),
                                between(TransactionEntityTable.operatedAt, periodStart, new Date(nextPeriodStart.getTime() - 1)),
                                buildScopeCondition(budgetId)
                            )
                        )
                )
        };
    })
}) {
    static readonly layer = Layer.effect(BudgetRepository, BudgetRepository.make);
}
