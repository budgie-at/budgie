import { makeTestDatabase } from '@budgie-at/test-kit';
import {
    AccountTypeEnum,
    CurrencyEnum,
    Db,
    InstrumentTypeEnum,
    SettingsEntityTable,
    TransactionEntityTable,
    TransactionEntryEntityTable,
    TransactionEntryTypeEnum,
    TransactionTypeEnum
} from '@budgie/contracts';
import { MoneyDataUpgradeService } from '@budgie/ledger';
import { EntryBaseValuationService, MarketPricedRevaluationService } from '@budgie/market';
import { describe, expect, it } from '@effect/vitest';
import { and, asc, count, eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Fiber from 'effect/Fiber';
import * as Stream from 'effect/Stream';

import { requireInstrument, seed, seedDailyPrice, testDb, TestLayer } from '../../harness';

const PENDING_DAY_COUNT = 240;
const ENTRIES_PER_DAY = 2;
const DAY_MS = 86_400_000;
const FIRST_PENDING_DAY = new Date('2025-01-01T12:00:00.000Z');
const CUT_ENTRIES_PER_DAY = 5;
const FIRST_BATCH_ENTRY_COUNT = 1000;
const LATE_DAY_INDEX = 220;
const MAX_STATEMENT_COUNT = 40;
const PENDING_ENTRY_AMOUNT = 1000;
const REVALUATION_PAGE_SIZE = 200;
const POUND_PRICE = 40_000;
const EURO_PRICE = 50_000;
const MISSING_BASE_INSTRUMENT = 'Base instrument not found';

const pendingDay = (index: number) => new Date(FIRST_PENDING_DAY.getTime() + (index % PENDING_DAY_COUNT) * DAY_MS);

const seedPendingEntries = (accountId: number, entriesPerDay: number) =>
    Effect.gen(function* () {
        const transactions = yield* testDb
            .insert(TransactionEntityTable)
            .values(
                Array.from({ length: PENDING_DAY_COUNT * entriesPerDay }, (_, index) => ({
                    type: TransactionTypeEnum.EXPENSE,
                    title: `Pending ${index}`,
                    operatedAt: pendingDay(index),
                    comment: '',
                    fromAccountId: accountId,
                    toAccountId: null,
                    exchangeRate: 1,
                    externalId: null,
                    externalSource: null,
                    updatedBy: null
                }))
            )
            .returning();

        yield* testDb.insert(TransactionEntryEntityTable).values(
            transactions.map(transaction => ({
                transactionId: transaction.id,
                accountId,
                type: TransactionEntryTypeEnum.CREDIT,
                amount: PENDING_ENTRY_AMOUNT,
                categoryId: null,
                mccCategoryId: null,
                externalId: null,
                exchangeRate: 1,
                baseInstrumentId: null,
                baseExchangeRate: null,
                baseAmount: null,
                toIban: null
            }))
        );

        return transactions.length;
    });

const seedHryvniaHistory = Effect.fnUntraced(function* (entriesPerDay: number) {
    const euro = yield* requireInstrument(CurrencyEnum.EUR);
    const hryvnia = yield* requireInstrument(CurrencyEnum.UAH);
    const account = yield* seed.account({ type: AccountTypeEnum.BANK, instrumentId: hryvnia.id });
    const totalEntryCount = yield* seedPendingEntries(account.id, entriesPerDay);

    yield* testDb.update(SettingsEntityTable).set({ defaultInstrumentId: euro.id });

    return { euro, hryvnia, totalEntryCount };
});

const readRates = Effect.map(
    testDb
        .select({ rate: TransactionEntryEntityTable.baseExchangeRate })
        .from(TransactionEntryEntityTable)
        .orderBy(asc(TransactionEntryEntityTable.id)),
    entries => entries.map(entry => entry.rate)
);

const readExpectedRates = Effect.fnUntraced(function* (sourceInstrumentId: number, targetInstrumentId: number, entryCount: number) {
    const entryBaseValuationService = yield* EntryBaseValuationService;
    const dayRates = yield* Effect.forEach(Array.from({ length: PENDING_DAY_COUNT }), (_, dayIndex) =>
        entryBaseValuationService.resolveHistoricalBaseExchangeRateOrNull(sourceInstrumentId, targetInstrumentId, pendingDay(dayIndex))
    );

    return Array.from({ length: entryCount }, (_, index) => dayRates[index % PENDING_DAY_COUNT]);
});

const runUpgrade = Effect.flatMap(MoneyDataUpgradeService, service => service.run(MISSING_BASE_INSTRUMENT));

const interruptUpgradeOnSecond = Effect.fnUntraced(function* (pattern: RegExp) {
    const matches: string[] = [];
    const observedDatabase = yield* makeTestDatabase(testDb.$client, statement => {
        if (pattern.test(statement) && matches.push(statement) === 2) {
            fiber.interruptUnsafe();
        }
    });
    const fiber = yield* Effect.forkChild(runUpgrade.pipe(Effect.provideService(Db, observedDatabase)));
    const exit = yield* Fiber.await(fiber);

    expect(Exit.hasInterrupts(exit)).toBe(true);
    expect(matches).toHaveLength(2);
});

const seedCryptoHistory = Effect.gen(function* () {
    const pound = yield* requireInstrument(CurrencyEnum.GBP);
    const euro = yield* requireInstrument(CurrencyEnum.EUR);
    const coin = yield* seed.instrument({ code: 'TCOIN', name: 'TCOIN', symbol: 'TCOIN', type: InstrumentTypeEnum.CRYPTO });
    const account = yield* seed.account({ type: AccountTypeEnum.CRYPTO, instrumentId: coin.id });
    const priceDate = FIRST_PENDING_DAY.toISOString().slice(0, 10);

    yield* seedDailyPrice(coin.id, pound.id, priceDate, POUND_PRICE);
    yield* seedDailyPrice(coin.id, euro.id, priceDate, EURO_PRICE);
    yield* seedPendingEntries(account.id, 1);
    yield* testDb.update(SettingsEntityTable).set({ defaultInstrumentId: pound.id });

    const countValued = (baseInstrumentId: number, price: number) =>
        testDb
            .select({ entryCount: count() })
            .from(TransactionEntryEntityTable)
            .where(
                and(
                    eq(TransactionEntryEntityTable.baseInstrumentId, baseInstrumentId),
                    eq(TransactionEntryEntityTable.baseAmount, PENDING_ENTRY_AMOUNT * price)
                )
            );

    return {
        coin,
        priceDate,
        switchToEuroDuring: <A, E, R>(work: Effect.Effect<A, E, R>) =>
            testDb.$client
                .unsafe(
                    `CREATE TRIGGER switch_currency AFTER UPDATE ON transaction_entries BEGIN UPDATE settings SET default_instrument_id = ${euro.id}; END`
                )
                .pipe(Effect.andThen(work), Effect.ensuring(Effect.orDie(testDb.$client.unsafe('DROP TRIGGER switch_currency')))),
        valuedCounts: Effect.map(
            Effect.all([countValued(pound.id, POUND_PRICE), countValued(euro.id, EURO_PRICE)]),
            ([[inPounds], [inEuros]]) => [inPounds.entryCount, inEuros.entryCount]
        )
    };
});

const expectRerunCompletes = Effect.fnUntraced(function* ({
    euro,
    hryvnia,
    totalEntryCount
}: Effect.Success<ReturnType<typeof seedHryvniaHistory>>) {
    const expectedRates = yield* readExpectedRates(hryvnia.id, euro.id, totalEntryCount);
    const isFirstBatchEntry = (_: unknown, index: number) => (index % PENDING_DAY_COUNT) * CUT_ENTRIES_PER_DAY < FIRST_BATCH_ENTRY_COUNT;

    expect(yield* readRates).toStrictEqual(expectedRates.map((rate, index) => (isFirstBatchEntry(rate, index) ? rate : null)));

    const result = yield* runUpgrade;

    expect(result).toMatchObject({ isRunning: false, totalEntryCount: totalEntryCount - FIRST_BATCH_ENTRY_COUNT, pendingEntryCount: 0 });
    expect(yield* readRates).toStrictEqual(expectedRates);
});

describe('money data upgrade progress', () => {
    it.effect('reports processed entries after every valued bucket, monotonically from 0 to the total', () =>
        Effect.gen(function* () {
            const moneyDataUpgradeService = yield* MoneyDataUpgradeService;
            const { totalEntryCount } = yield* seedHryvniaHistory(ENTRIES_PER_DAY);

            const collector = yield* Effect.forkChild(
                Stream.runCollect(
                    Stream.takeUntil(
                        moneyDataUpgradeService.changes,
                        snapshot => !snapshot.isRunning && snapshot.processedEntryCount === totalEntryCount
                    )
                ),
                { startImmediately: true }
            );

            yield* Effect.yieldNow;

            const result = yield* moneyDataUpgradeService.run(MISSING_BASE_INSTRUMENT);
            const snapshots = yield* Fiber.join(collector);
            const valuingCounts = snapshots
                .filter(snapshot => snapshot.isRunning && !snapshot.isUpdatingBalances && snapshot.totalEntryCount === totalEntryCount)
                .map(snapshot => snapshot.processedEntryCount);

            expect(valuingCounts).toStrictEqual(
                Array.from({ length: PENDING_DAY_COUNT + 1 }, (_, bucketIndex) => bucketIndex * ENTRIES_PER_DAY)
            );
            expect(result).toMatchObject({ isRunning: false, processedEntryCount: totalEntryCount, pendingEntryCount: 0 });
            expect(yield* moneyDataUpgradeService.refreshSnapshot(MISSING_BASE_INSTRUMENT)).toMatchObject({ pendingEntryCount: 0 });
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('values many days with a bounded number of statements', () =>
        Effect.gen(function* () {
            const { euro, hryvnia, totalEntryCount } = yield* seedHryvniaHistory(ENTRIES_PER_DAY);
            const statements: string[] = [];
            const observedDatabase = yield* makeTestDatabase(testDb.$client, statement => statements.push(statement));

            yield* runUpgrade.pipe(Effect.provideService(Db, observedDatabase));

            expect(statements.length).toBeGreaterThan(0);
            expect(statements.length).toBeLessThan(MAX_STATEMENT_COUNT);
            expect(yield* readRates).toStrictEqual(yield* readExpectedRates(hryvnia.id, euro.id, totalEntryCount));
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('keeps finished batches and completes on rerun when an update fails halfway through its rows', () =>
        Effect.gen(function* () {
            const history = yield* seedHryvniaHistory(CUT_ENTRIES_PER_DAY);

            yield* testDb.$client.unsafe(
                `CREATE TRIGGER cut_update BEFORE UPDATE ON transaction_entries WHEN NEW.id = (SELECT MIN(id) + ${LATE_DAY_INDEX} FROM transaction_entries) BEGIN SELECT RAISE(ABORT, 'cut'); END`
            );
            const exit = yield* Effect.exit(runUpgrade);
            yield* testDb.$client.unsafe('DROP TRIGGER cut_update');

            expect(Exit.isFailure(exit)).toBe(true);
            yield* expectRerunCompletes(history);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('rolls the open batch back and completes on rerun when interrupted between its update and commit', () =>
        Effect.gen(function* () {
            const history = yield* seedHryvniaHistory(CUT_ENTRIES_PER_DAY);
            yield* interruptUpgradeOnSecond(/UPDATE transaction_entries/u);
            yield* expectRerunCompletes(history);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('stops running when interrupted while counting the remaining entries', () =>
        Effect.gen(function* () {
            yield* seedHryvniaHistory(ENTRIES_PER_DAY);
            yield* interruptUpgradeOnSecond(/^select count\(/iu);

            expect(yield* runUpgrade).toMatchObject({ isRunning: false, lastError: null, pendingEntryCount: 0 });
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('keeps each amount in the currency it was valued in and reports the rest as pending after a currency switch', () =>
        Effect.gen(function* () {
            const { switchToEuroDuring, valuedCounts } = yield* seedCryptoHistory;
            const switched = yield* switchToEuroDuring(runUpgrade);

            expect(yield* valuedCounts).toStrictEqual([REVALUATION_PAGE_SIZE, PENDING_DAY_COUNT - REVALUATION_PAGE_SIZE]);
            expect(switched).toMatchObject({ isRunning: false, lastError: null, pendingEntryCount: REVALUATION_PAGE_SIZE });
            expect(yield* runUpgrade).toMatchObject({ isRunning: false, lastError: null, pendingEntryCount: 0 });
            expect(yield* valuedCounts).toStrictEqual([0, PENDING_DAY_COUNT]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('keeps each amount in the currency it was valued in when the currency switches during a price job', () =>
        Effect.gen(function* () {
            const { coin, priceDate, switchToEuroDuring, valuedCounts } = yield* seedCryptoHistory;
            const repair = Effect.flatMap(MarketPricedRevaluationService, service =>
                service.repairAfterPriceJob(
                    { instrumentId: coin.id, fromDate: priceDate, toDate: priceDate },
                    InstrumentTypeEnum.CRYPTO,
                    true
                )
            ).pipe(Effect.provide(MarketPricedRevaluationService.layer));
            yield* switchToEuroDuring(repair);

            expect(yield* valuedCounts).toStrictEqual([REVALUATION_PAGE_SIZE, PENDING_DAY_COUNT - REVALUATION_PAGE_SIZE]);

            yield* runUpgrade;

            expect(yield* valuedCounts).toStrictEqual([0, PENDING_DAY_COUNT]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('values later batches with a rate that changes while the first batch is written', () =>
        Effect.gen(function* () {
            const { euro, hryvnia, totalEntryCount } = yield* seedHryvniaHistory(CUT_ENTRIES_PER_DAY);
            const lateDay = pendingDay(LATE_DAY_INDEX).toISOString().slice(0, 10);

            yield* testDb.$client.unsafe(
                `CREATE TRIGGER late_rate AFTER UPDATE ON transaction_entries WHEN NEW.id = (SELECT MIN(id) FROM transaction_entries) BEGIN INSERT OR REPLACE INTO historical_exchange_rates (source_instrument_id, target_instrument_id, rate_date, rate) VALUES (${hryvnia.id}, ${euro.id}, '${lateDay}', 0.5); END`
            );
            yield* runUpgrade;

            const rates = yield* readRates;

            expect(rates[LATE_DAY_INDEX]).toBe(0.5);
            expect(rates).toStrictEqual(yield* readExpectedRates(hryvnia.id, euro.id, totalEntryCount));
        }).pipe(Effect.provide(TestLayer))
    );
});
