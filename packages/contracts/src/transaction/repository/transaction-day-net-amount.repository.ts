import { type SQLWrapper, and, eq, gte, inArray, isNull, lte, sql } from 'drizzle-orm';
import { alias, unionAll } from 'drizzle-orm/sqlite-core';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isNotEmptyArray } from '@rnw-community/shared';

import { transactionFilters } from '../../@generic/repository/base-transaction-filter.repository';
import { Db } from '../../@generic/service/db.service';
import { AccountTypeEnum } from '../../account/enum/account-type.enum';
import { AccountEntityTable } from '../../account/table/account-entity.table';
import { InstrumentTypeEnum } from '../../instrument/enum/instrument-type.enum';
import { InstrumentEntityTable } from '../../instrument/table/instrument-entity.table';
import { TransactionEntryTypeEnum } from '../../transaction-entry/enum/transaction-entry-type.enum';
import { TransactionEntryEntityTable } from '../../transaction-entry/table/transaction-entry-entity.table';
import { TransactionConsolidationTypeEnum } from '../enum/transaction-consolidation-type.enum';
import { TransactionEntityTable } from '../table/transaction-entity.table';

import type { TransactionDayNetAmountRowInterface } from '../interface/transaction-day-net-amount-row.interface';

export class TransactionDayNetAmountRepository extends Context.Service<TransactionDayNetAmountRepository>()(
    '@budgie/contracts/TransactionDayNetAmountRepository',
    {
        make: Effect.sync(() => {
            const buildEntryAccountConditions = (accountIds: number[] | null, isAccountDriven: boolean) => {
                const accountId = isAccountDriven
                    ? sql`${TransactionEntryEntityTable.accountId}`
                    : sql`+${TransactionEntryEntityTable.accountId}`;

                return isNotEmptyArray(accountIds) ? [inArray(accountId, accountIds)] : [];
            };

            const accountEntryReadCost = 4;

            const isCheaperToReadByAccount = Effect.fnUntraced(function* (accountIds: number[], from: Date, to: Date) {
                const rangeCount = yield* Db.query(db =>
                    db.$count(
                        TransactionEntityTable,
                        and(
                            isNull(TransactionEntityTable.deletedAt),
                            gte(TransactionEntityTable.operatedAt, from),
                            lte(TransactionEntityTable.operatedAt, to)
                        )
                    )
                );
                const entryLimit = Math.ceil(rangeCount / accountEntryReadCost);
                const entryCount = yield* Db.query(db =>
                    db.$count(
                        db
                            .select({ id: TransactionEntryEntityTable.id })
                            .from(TransactionEntryEntityTable)
                            .where(inArray(TransactionEntryEntityTable.accountId, accountIds))
                            .limit(entryLimit)
                            .as('account_entries')
                    )
                );

                return entryCount < entryLimit;
            });

            const buildDayNetAmountFields = (operatedAt: SQLWrapper, defaultInstrumentId: number) => {
                const signSql = sql`CASE ${TransactionEntryEntityTable.type} WHEN ${TransactionEntryTypeEnum.DEBIT} THEN 1 ELSE -1 END`;

                return {
                    day: sql<string>`date(${operatedAt}, 'unixepoch', 'localtime')`.as('day'),
                    instrumentId: AccountEntityTable.instrumentId,
                    instrumentSymbol: InstrumentEntityTable.symbol,
                    instrumentType: InstrumentEntityTable.type,
                    hasSecurity:
                        sql<boolean>`${InstrumentEntityTable.type} IN (${InstrumentTypeEnum.EQUITY}, ${InstrumentTypeEnum.ETF}, ${InstrumentTypeEnum.FUND})`
                            .mapWith(Boolean)
                            .as('has_security'),
                    amount: sql<number>`SUM(${signSql} * ${TransactionEntryEntityTable.amount})`.mapWith(Number).as('amount'),
                    baseAmount: sql<number>`COALESCE(SUM(${signSql} * ${TransactionEntryEntityTable.baseAmount}), 0)`
                        .mapWith(Number)
                        .as('base_amount'),
                    unvaluedCount:
                        sql<number>`SUM(CASE WHEN ${TransactionEntryEntityTable.baseAmount} IS NULL OR ${TransactionEntryEntityTable.baseInstrumentId} IS NOT ${defaultInstrumentId} THEN 1 ELSE 0 END)`
                            .mapWith(Number)
                            .as('unvalued_count')
                };
            };

            return {
                getDayNetAmounts: Effect.fn('TransactionDayNetAmountRepository.getDayNetAmounts')(function* (
                    accountIds: number[] | null,
                    from: Date,
                    to: Date,
                    defaultInstrumentId: number
                ) {
                    const debtAccounts = isNotEmptyArray(accountIds)
                        ? yield* Db.query(db =>
                              db
                                  .select({ id: AccountEntityTable.id })
                                  .from(AccountEntityTable)
                                  .where(and(inArray(AccountEntityTable.id, accountIds), eq(AccountEntityTable.type, AccountTypeEnum.DEBT)))
                                  .limit(1)
                          )
                        : [];

                    if (isNotEmptyArray(debtAccounts)) {
                        return [];
                    }

                    const originalTransaction = alias(TransactionEntityTable, 'original_transaction');
                    const isAccountDriven = isNotEmptyArray(accountIds) && (yield* isCheaperToReadByAccount(accountIds, from, to));
                    const rows = yield* Db.query(db => {
                        const ledgerFields = buildDayNetAmountFields(TransactionEntityTable.operatedAt, defaultInstrumentId);
                        const refundFields = buildDayNetAmountFields(originalTransaction.operatedAt, defaultInstrumentId);
                        const ledger = isAccountDriven
                            ? db.select(ledgerFields).from(TransactionEntryEntityTable).crossJoin(TransactionEntityTable)
                            : db.select(ledgerFields).from(TransactionEntityTable).crossJoin(TransactionEntryEntityTable);
                        const refunds = isAccountDriven
                            ? db.select(refundFields).from(TransactionEntryEntityTable).crossJoin(originalTransaction)
                            : db.select(refundFields).from(originalTransaction).crossJoin(TransactionEntryEntityTable);

                        return unionAll(
                            ledger
                                .innerJoin(AccountEntityTable, eq(AccountEntityTable.id, TransactionEntryEntityTable.accountId))
                                .innerJoin(InstrumentEntityTable, eq(InstrumentEntityTable.id, AccountEntityTable.instrumentId))
                                .where(
                                    and(
                                        eq(TransactionEntryEntityTable.transactionId, TransactionEntityTable.id),
                                        transactionFilters.buildLedgerEntryCondition(),
                                        transactionFilters.buildVisibleTransactionCondition(),
                                        gte(TransactionEntityTable.operatedAt, from),
                                        lte(TransactionEntityTable.operatedAt, to),
                                        ...buildEntryAccountConditions(accountIds, isAccountDriven)
                                    )
                                )
                                .groupBy(sql`day`, AccountEntityTable.instrumentId),
                            refunds
                                .crossJoin(TransactionEntityTable)
                                .innerJoin(AccountEntityTable, eq(AccountEntityTable.id, TransactionEntryEntityTable.accountId))
                                .innerJoin(InstrumentEntityTable, eq(InstrumentEntityTable.id, AccountEntityTable.instrumentId))
                                .where(
                                    and(
                                        isNull(originalTransaction.deletedAt),
                                        gte(originalTransaction.operatedAt, from),
                                        lte(originalTransaction.operatedAt, to),
                                        eq(TransactionEntryEntityTable.originalTransactionId, originalTransaction.id),
                                        isNull(TransactionEntryEntityTable.deletedAt),
                                        eq(TransactionEntityTable.id, TransactionEntryEntityTable.transactionId),
                                        transactionFilters.buildVisibleTransactionCondition(),
                                        eq(TransactionEntityTable.consolidationType, TransactionConsolidationTypeEnum.REFUND),
                                        ...buildEntryAccountConditions(accountIds, isAccountDriven)
                                    )
                                )
                                .groupBy(sql`day`, AccountEntityTable.instrumentId)
                        );
                    });

                    const instrumentIdsByDay = new Map<string, Set<number>>();
                    const days = new Map<string, TransactionDayNetAmountRowInterface>();

                    for (const row of rows) {
                        const day = days.get(row.day);
                        const instrumentIds = instrumentIdsByDay.get(row.day) ?? new Set<number>();

                        instrumentIdsByDay.set(row.day, instrumentIds.add(row.instrumentId));
                        days.set(row.day, {
                            day: row.day,
                            amount: (day?.amount ?? 0) + row.amount,
                            baseAmount: (day?.baseAmount ?? 0) + row.baseAmount,
                            instrumentSymbol: day?.instrumentSymbol ?? row.instrumentSymbol,
                            instrumentType: day?.instrumentType ?? row.instrumentType,
                            hasSecurity: (day?.hasSecurity ?? false) || row.hasSecurity,
                            instrumentCount: instrumentIds.size,
                            unvaluedCount: (day?.unvaluedCount ?? 0) + row.unvaluedCount
                        });
                    }

                    return [...days.values()];
                })
            };
        })
    }
) {
    static readonly layer = Layer.effect(TransactionDayNetAmountRepository, TransactionDayNetAmountRepository.make);
}
