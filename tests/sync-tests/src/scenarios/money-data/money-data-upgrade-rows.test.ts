import { makeTestDatabase } from '@budgie-at/test-kit';
import {
    AccountEntityTable,
    AccountTypeEnum,
    CurrencyEnum,
    Db,
    HistoricalExchangeRateEntityTable,
    SettingsEntityTable,
    TransactionEntityTable,
    TransactionEntryEntityTable
} from '@budgie/contracts';
import { MoneyDataUpgradeService } from '@budgie/ledger';
import { describe, expect, it } from '@effect/vitest';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { fetchEntryValuation, requireInstrument, seed, testDb, TestLayer } from '../../harness';

import type { EntryBaseValuationUpdateInterface } from '@budgie/contracts';

const ENTRY_AMOUNT = 5;
const DELETED_AT = new Date('2026-08-20T00:00:00.000Z');
const BEYOND_CALENDAR = '+058580-05-02T00:00:00.000Z';
const PENDING = { baseInstrumentId: null, baseExchangeRate: null, baseAmount: null };

const seedEntry = (accountId: number, operatedAt: string, valuation: Omit<EntryBaseValuationUpdateInterface, 'id'> = PENDING) =>
    seed.valuedIncome({ accountId, amount: ENTRY_AMOUNT, operatedAt: new Date(operatedAt), title: operatedAt, ...valuation });

const seedRefund = Effect.fnUntraced(function* (accountId: number, originalTransactionId: number) {
    const refund = yield* seedEntry(accountId, '2026-08-11T12:00:00.000Z');

    yield* testDb
        .update(TransactionEntryEntityTable)
        .set({ originalTransactionId })
        .where(eq(TransactionEntryEntityTable.id, refund.entry.id));

    return refund;
});

const seedHryvniaCash = Effect.fnUntraced(function* (dayRates: Record<string, number>) {
    const dollar = yield* requireInstrument(CurrencyEnum.USD);
    const hryvnia = yield* requireInstrument(CurrencyEnum.UAH);

    yield* testDb.update(SettingsEntityTable).set({ defaultInstrumentId: dollar.id });
    yield* testDb.insert(HistoricalExchangeRateEntityTable).values(
        Object.entries(dayRates).map(([rateDate, rate]) => ({
            sourceInstrumentId: hryvnia.id,
            targetInstrumentId: dollar.id,
            rateDate,
            rate
        }))
    );

    return { dollar, cash: yield* seed.account({ type: AccountTypeEnum.CASH, instrumentId: hryvnia.id }) };
});

describe('money data upgrade rows', () => {
    it.effect('converts exactly the pending rows, each at the rate of its own UTC day', () =>
        Effect.gen(function* () {
            const dollar = yield* requireInstrument(CurrencyEnum.USD);
            const hryvnia = yield* requireInstrument(CurrencyEnum.UAH);
            const coin = yield* requireInstrument('BTC');
            const cash = yield* seed.account({ type: AccountTypeEnum.CASH, instrumentId: hryvnia.id });
            const archived = yield* seed.account({ type: AccountTypeEnum.CASH, instrumentId: hryvnia.id });
            const coinCash = yield* seed.account({ type: AccountTypeEnum.CASH, instrumentId: coin.id });
            const wallet = yield* seed.account({ type: AccountTypeEnum.CRYPTO, instrumentId: coin.id });
            const converted = { baseInstrumentId: dollar.id, baseExchangeRate: 0.9, baseAmount: 4 };
            const estimated = { baseInstrumentId: dollar.id, baseExchangeRate: null, baseAmount: 7 };
            const firstDay = { baseInstrumentId: dollar.id, baseExchangeRate: 0.3, baseAmount: 2 };

            yield* testDb.update(SettingsEntityTable).set({ defaultInstrumentId: dollar.id });
            yield* testDb.insert(HistoricalExchangeRateEntityTable).values([
                { sourceInstrumentId: hryvnia.id, targetInstrumentId: dollar.id, rateDate: '2026-08-09', rate: 0.7 },
                { sourceInstrumentId: hryvnia.id, targetInstrumentId: dollar.id, rateDate: '2026-08-10', rate: 0.3 },
                { sourceInstrumentId: hryvnia.id, targetInstrumentId: dollar.id, rateDate: '2026-08-11', rate: 0.5 },
                { sourceInstrumentId: coin.id, targetInstrumentId: dollar.id, rateDate: '2026-08-10', rate: 2 }
            ]);

            const firstSecond = yield* seedEntry(cash.id, '2026-08-10T00:00:00.000Z');
            const deletedOriginal = yield* seedEntry(cash.id, '2026-08-10T12:00:00.000Z');
            const cases = [
                { row: firstSecond, expected: firstDay },
                { row: yield* seedEntry(cash.id, '2026-08-10T23:59:59.000Z'), expected: firstDay },
                {
                    row: yield* seedEntry(cash.id, '2026-08-11T00:00:00.000Z'),
                    expected: { baseInstrumentId: dollar.id, baseExchangeRate: 0.5, baseAmount: 3 }
                },
                { row: yield* seedEntry(cash.id, '2026-08-12T00:00:00.000Z', estimated), expected: estimated },
                { row: yield* seedEntry(cash.id, '2026-08-10T12:00:00.000Z', converted), expected: converted },
                { row: yield* seedRefund(cash.id, firstSecond.transaction.id), expected: firstDay },
                { row: yield* seedRefund(cash.id, deletedOriginal.transaction.id), expected: PENDING },
                { row: yield* seedEntry(archived.id, '2026-08-10T12:00:00.000Z'), expected: PENDING },
                {
                    row: yield* seedEntry(coinCash.id, '2026-08-10T12:00:00.000Z'),
                    expected: { baseInstrumentId: dollar.id, baseExchangeRate: 2, baseAmount: 10 }
                },
                { row: yield* seedEntry(wallet.id, '2026-08-10T12:00:00.000Z', estimated), expected: estimated }
            ];

            yield* testDb
                .update(TransactionEntityTable)
                .set({ deletedAt: DELETED_AT })
                .where(eq(TransactionEntityTable.id, deletedOriginal.transaction.id));
            yield* testDb.update(AccountEntityTable).set({ deletedAt: DELETED_AT }).where(eq(AccountEntityTable.id, archived.id));
            yield* Effect.flatMap(MoneyDataUpgradeService, service => service.run('Base instrument not found'));

            const valuations = yield* Effect.forEach(cases, ({ row }) => fetchEntryValuation(testDb, row.entry.id));

            expect(valuations).toStrictEqual(cases.map(({ expected }) => expected));
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('keeps a row whose date has no calendar day pending without changing the rates of other days', () =>
        Effect.gen(function* () {
            const service = yield* MoneyDataUpgradeService;
            const { dollar, cash } = yield* seedHryvniaCash({ '2020-01-01': 0.9, '2026-08-10': 0.3, '2026-08-11': 0.5 });
            const rows = yield* Effect.forEach(['2026-08-10T12:00:00.000Z', '2026-08-11T12:00:00.000Z', BEYOND_CALENDAR], operatedAt =>
                seedEntry(cash.id, operatedAt)
            );
            const readValuations = Effect.forEach(rows, ({ entry }) => fetchEntryValuation(testDb, entry.id));
            const expected = [
                { baseInstrumentId: dollar.id, baseExchangeRate: 0.3, baseAmount: 2 },
                { baseInstrumentId: dollar.id, baseExchangeRate: 0.5, baseAmount: 3 },
                PENDING
            ];

            expect(yield* service.run('Base instrument not found')).toMatchObject({
                isRunning: false,
                totalEntryCount: 3,
                processedEntryCount: 2,
                pendingEntryCount: 1,
                lastError: null
            });
            expect(yield* readValuations).toStrictEqual(expected);
            expect(yield* service.run('Base instrument not found')).toMatchObject({
                isRunning: false,
                totalEntryCount: 1,
                processedEntryCount: 0,
                pendingEntryCount: 1,
                lastError: null
            });
            expect(yield* readValuations).toStrictEqual(expected);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('finds pending entries and refunds through an index when the statistics predate an import', () =>
        Effect.gen(function* () {
            const { dollar, cash } = yield* seedHryvniaCash({ '2026-08-10': 0.3, '2026-08-11': 0.5 });
            const purchase = yield* seedEntry(cash.id, '2026-08-10T12:00:00.000Z');

            yield* testDb.$client.unsafe('ANALYZE');

            const refund = yield* seedRefund(cash.id, purchase.transaction.id);
            const imported = yield* Effect.replicateEffect(seedEntry(cash.id, '2026-08-11T12:00:00.000Z'), 40);
            const statements: string[] = [];
            const observedDatabase = yield* makeTestDatabase(testDb.$client, statement => statements.push(statement));

            yield* Effect.flatMap(MoneyDataUpgradeService, service => service.run('Base instrument not found')).pipe(
                Effect.provideService(Db, observedDatabase)
            );

            const updates = statements.filter(statement => statement.includes('valued AS MATERIALIZED'));
            const plan = yield* testDb.$client.unsafe<{ readonly detail: string }>(`EXPLAIN QUERY PLAN ${updates[0]}`);
            const valuations = yield* Effect.forEach([purchase, refund, ...imported], ({ entry }) => fetchEntryValuation(testDb, entry.id));
            const firstDay = { baseInstrumentId: dollar.id, baseExchangeRate: 0.3, baseAmount: 2 };

            expect(updates).toHaveLength(1);
            expect(plan.map(step => step.detail).filter(detail => /^(?:SCAN|SEARCH) te\b/u.test(detail))).toStrictEqual([
                expect.stringMatching(/^SEARCH te USING .*\(transaction_id=\?/u),
                expect.stringMatching(/^SEARCH te USING .*\(original_transaction_id=\?/u)
            ]);
            expect(valuations).toStrictEqual([
                firstDay,
                firstDay,
                ...imported.map(() => ({ baseInstrumentId: dollar.id, baseExchangeRate: 0.5, baseAmount: 3 }))
            ]);
        }).pipe(Effect.provide(TestLayer))
    );
});
