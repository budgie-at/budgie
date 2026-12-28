import {
    AccountEntityTable,
    buildSpendingEntryCondition,
    getExchangeRateWithHistoricalFallbackSql,
    RecurringSeriesEntityTable,
    RecurringSeriesKindEnum,
    RecurringSeriesTransactionEntityTable,
    TransactionConsolidationTypeEnum,
    TransactionEntityTable,
    TransactionEntryEntityTable,
    TransactionEntryTypeEnum,
    transactionFilters,
    TransactionTypeEnum,
    YieldKindEnum
} from '@budgie/contracts';
import { and, eq, gt, isNull, ne, or, sql } from 'drizzle-orm';

import { isDefined } from '@rnw-community/shared';

import type { DB } from '@budgie/contracts';
import type { SQL } from 'drizzle-orm';

export const buildInstrumentRatesCte = (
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
export const chargeKindConditions = {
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

const categorizedTransactions = sql`${TransactionEntityTable.id} IN (SELECT ${TransactionEntryEntityTable.transactionId} FROM ${TransactionEntryEntityTable} WHERE ${TransactionEntryEntityTable.categoryId} IS NOT NULL AND ${TransactionEntryEntityTable.deletedAt} IS NULL)`;
export const currentChargeCondition = and(buildSpendingEntryCondition(), eq(AccountEntityTable.isActive, true));
export const liveLinkedTransactionCondition = sql`${TransactionEntityTable.id} IN (SELECT ${RecurringSeriesTransactionEntityTable.transactionId} FROM ${RecurringSeriesTransactionEntityTable} WHERE ${RecurringSeriesTransactionEntityTable.deletedAt} IS NULL)`;
export const selectCharges = <Kind>(db: DB, defaultInstrumentId: number | null, kind: SQL<Kind>, filter: SQL | undefined) => {
    const [distinct, rates] = buildInstrumentRatesCte(db, defaultInstrumentId, AccountEntityTable);

    return db
        .with(distinct, rates)
        .select({
            transactionId: TransactionEntityTable.id,
            operatedAt: TransactionEntityTable.operatedAt,
            title: TransactionEntityTable.title,
            comment: TransactionEntityTable.comment,
            defaultAmount: sql<number>`${TransactionEntryEntityTable.amount} * COALESCE(${rates.rate}, 1.0)`.as('default_amount'),
            kind: kind.as('kind'),
            nativeAmount: TransactionEntryEntityTable.amount,
            instrumentId: AccountEntityTable.instrumentId,
            counterpartyIban: TransactionEntryEntityTable.toIban,
            accountId: TransactionEntryEntityTable.accountId,
            categoryId: TransactionEntryEntityTable.categoryId
        })
        .from(TransactionEntityTable)
        .innerJoin(TransactionEntryEntityTable, eq(TransactionEntryEntityTable.transactionId, TransactionEntityTable.id))
        .innerJoin(AccountEntityTable, eq(TransactionEntryEntityTable.accountId, AccountEntityTable.id))
        .leftJoin(rates, eq(rates.instrumentId, AccountEntityTable.instrumentId))
        .where(
            and(
                transactionFilters.buildVisibleTransactionCondition(),
                transactionFilters.buildCategorizableEntryCondition(),
                transactionFilters.buildNonDebtAccountCondition(),
                gt(TransactionEntryEntityTable.amount, 0),
                or(ne(TransactionEntityTable.title, ''), ne(TransactionEntityTable.comment, ''), categorizedTransactions),
                filter
            )
        );
};
