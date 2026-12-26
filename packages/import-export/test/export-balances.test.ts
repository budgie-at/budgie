import { assertStoredBalancesMatchLedger, TestSeedService } from '@budgie-at/test-kit';
import { AccountBalanceRepository, AccountEntityTable, convertFromMicroUnits, convertToMicroUnits, Db } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { ExporterService } from '../src/export/service/exporter.service';
import { IMPORT_PRESETS } from '../src/import/constant/import-presets.constant';
import { ImportPresetEnum } from '../src/import/enum/import-preset.enum';
import { ImporterService } from '../src/import/service/importer.service';

import { TestLayer } from './import-export-test-layer';

const OPERATED_AT = new Date('2026-01-15T12:00:00');

const ledgerBalances = Effect.gen(function* () {
    const accounts = yield* Db.query(db => db.select().from(AccountEntityTable));
    const balances = yield* (yield* AccountBalanceRepository).getLedgerBalances(accounts.map(account => account.id));

    return Object.fromEntries(
        accounts.map(account => [account.title.toLowerCase().replace(/ usd$/u, ''), convertFromMicroUnits(balances.get(account.id) ?? 0)])
    );
});

const roundTrip = Effect.gen(function* () {
    const csv = yield* (yield* ExporterService).exportToCsv();
    const { rowErrors, transactions } = yield* (yield* ImporterService).replaceAll(IMPORT_PRESETS[ImportPresetEnum.Budgie], csv);

    expect(rowErrors).toEqual([]);
    yield* assertStoredBalancesMatchLedger(yield* Db);

    return { balances: yield* ledgerBalances, types: transactions.map(transaction => transaction.type).sort() };
});

const runSql = (sql: string) => Effect.flatMap(Db, database => database.$client.unsafe(sql));

const seedAccounts = Effect.gen(function* () {
    const seed = new TestSeedService(yield* Db);
    const card = yield* seed.account({ title: 'Card' });
    const savings = yield* seed.account({ title: 'Savings' });

    return { card, savings, seed };
});

const seedTransfer = Effect.gen(function* () {
    const { card, savings, seed } = yield* seedAccounts;
    const transfer = yield* seed.directTransfer({
        exchangeRate: 1,
        operatedAt: OPERATED_AT,
        sourceAccountId: card.id,
        sourceAmount: convertToMicroUnits(10),
        sourceEntryExchangeRate: 1,
        targetAccountId: savings.id,
        targetAmount: convertToMicroUnits(10),
        toIban: null
    });

    return { card, savings, seed, transfer };
});

describe('import-export/export-balances', () => {
    it.live('keeps bank expenses and incomes, which only have one account', () =>
        Effect.gen(function* () {
            const { card, seed } = yield* seedAccounts;
            yield* seed.bankPairExpense(
                { externalId: 'out', operatedAt: OPERATED_AT },
                { accountId: card.id, amount: convertToMicroUnits(30) }
            );
            yield* seed.bankPairIncome(
                { externalId: 'in', operatedAt: OPERATED_AT },
                { accountId: card.id, amount: convertToMicroUnits(100) }
            );

            expect(yield* roundTrip).toEqual({ balances: { card: 70 }, types: ['EXPENSE', 'INCOME'] });
        }).pipe(Effect.provide(TestLayer))
    );

    it.live('keeps the expenses of an archived account', () =>
        Effect.gen(function* () {
            const { card, seed } = yield* seedAccounts;
            yield* seed.bankPairExpense(
                { externalId: 'out', operatedAt: OPERATED_AT },
                { accountId: card.id, amount: convertToMicroUnits(30) }
            );
            yield* runSql(`UPDATE accounts SET deleted_at = 1 WHERE id = ${card.id}`);

            expect(yield* roundTrip).toEqual({ balances: { card: -30 }, types: ['EXPENSE'] });
        }).pipe(Effect.provide(TestLayer))
    );

    it.live('keeps the fee of an income as an outflow', () =>
        Effect.gen(function* () {
            const { card, seed } = yield* seedAccounts;
            const income = yield* seed.bankPairIncome(
                { externalId: 'in', operatedAt: OPERATED_AT },
                { accountId: card.id, amount: convertToMicroUnits(100) }
            );
            yield* seed.feeEntry(income.id, 'fee', { accountId: card.id, amount: convertToMicroUnits(1) });

            expect(yield* roundTrip).toEqual({ balances: { card: 99 }, types: ['EXPENSE', 'INCOME'] });
        }).pipe(Effect.provide(TestLayer))
    );

    it.live('keeps the fee of a transfer', () =>
        Effect.gen(function* () {
            const { card, seed, transfer } = yield* seedTransfer;
            yield* seed.feeEntry(transfer.id, 'fee', { accountId: card.id, amount: convertToMicroUnits(1) });

            expect(yield* roundTrip).toEqual({ balances: { card: -11, savings: 10 }, types: ['EXPENSE', 'TRANSFER'] });
        }).pipe(Effect.provide(TestLayer))
    );

    it.live('keeps amounts with three decimals', () =>
        Effect.gen(function* () {
            const { card, savings, seed } = yield* seedAccounts;
            yield* seed.directTransfer({
                exchangeRate: 1,
                operatedAt: OPERATED_AT,
                sourceAccountId: card.id,
                sourceAmount: convertToMicroUnits(1.234),
                sourceEntryExchangeRate: 1,
                targetAccountId: savings.id,
                targetAmount: convertToMicroUnits(0.125),
                toIban: null
            });

            expect(yield* roundTrip).toEqual({ balances: { card: -1.234, savings: 0.125 }, types: ['TRANSFER'] });
        }).pipe(Effect.provide(TestLayer))
    );

    it.live('keeps a transfer that has only one side left', () =>
        Effect.gen(function* () {
            const { savings } = yield* seedTransfer;
            yield* runSql(`UPDATE transaction_entries SET deleted_at = 1 WHERE account_id = ${savings.id}`);

            expect(yield* roundTrip).toEqual({ balances: { card: -10 }, types: ['EXPENSE'] });
        }).pipe(Effect.provide(TestLayer))
    );

    it.live('keeps a refund that was merged into its expense', () =>
        Effect.gen(function* () {
            const { card, seed } = yield* seedAccounts;
            const { expense, refunds } = yield* seed.refundedExpense({
                accountId: card.id,
                expenseAmount: convertToMicroUnits(50),
                refundAmounts: [convertToMicroUnits(20)]
            });
            yield* runSql(
                `UPDATE transaction_entries SET transaction_id = ${expense.id}, original_transaction_id = transaction_id WHERE transaction_id = ${refunds[0].id}`
            );
            yield* runSql(`UPDATE transactions SET consolidation_parent_transaction_id = ${expense.id} WHERE id = ${refunds[0].id}`);
            yield* runSql(`UPDATE transactions SET consolidation_type = 'REFUND' WHERE id = ${expense.id}`);

            expect(yield* roundTrip).toEqual({ balances: { card: -30 }, types: ['EXPENSE', 'INCOME'] });
        }).pipe(Effect.provide(TestLayer))
    );
});
