import {
    AccountEntityTable,
    AccountTypeEnum,
    CurrencyEnum,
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
});
