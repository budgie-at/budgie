import { assertStoredBalancesMatchLedger } from '@budgie-at/test-kit';
import {
    AccountBalanceRepository,
    AccountDebtTypeEnum,
    AccountEntityTable,
    AccountRepository,
    AccountTypeEnum,
    convertToMicroUnits,
    CurrencyEnum,
    DebtEventDirectionEnum,
    DebtEventEntityTable,
    DebtEventSourceEnum,
    HistoricalExchangeRateEntityTable,
    InstrumentDailyMarketPriceEntityTable,
    InstrumentMarketDataJobEntityTable,
    InstrumentMarketDataJobStatusEnum,
    TransactionEntryEntityTable
} from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import { and, eq, ne } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined } from '@rnw-community/shared';

import { formatUtcDay } from '../src/@generic/utils/format-utc-day.util';
import { HistoricalExchangeRateRepository } from '../src/historical-exchange-rate/repository/historical-exchange-rate.repository';
import { InstrumentMarketEventRepository } from '../src/market-data/repository/instrument-market-event.repository';
import { HistoricalMarketDataService } from '../src/market-data/service/historical-market-data.service';

import {
    makeRoutedFakeHttpClientLayer,
    requireInstrumentByCode,
    setDefaultInstrument,
    TestLayer,
    testDb,
    testSeedService
} from './test-context';
import { at, daysBetween, seedPrices, seedStock, seedUnits, setToday, WealthLayer } from './wealth-test-kit';

const SECONDS_PER_DAY = 86_400;
const today = '2026-12-07';
const splitDay = '2026-11-27';
const marketPrice = { close: 90, adjclose: 90 };
const unsplitSymbol = 'LEGACY';
const firstFrankfurterDay = '2025-01-01';
const toSeconds = (day: string) => Date.parse(`${day}T12:00:00.000Z`) / 1000;
const isWeekend = (second: number) => [0, 6].includes(new Date(second * 1000).getUTCDay());

const chartFor = (url: URL) => {
    const firstSecond = Number(url.searchParams.get('period1'));
    const lastSecond = Number(url.searchParams.get('period2'));
    const timestamps = Array.from(
        { length: Math.max(Math.ceil((lastSecond - firstSecond) / SECONDS_PER_DAY), 0) },
        (_day, index) => firstSecond + index * SECONDS_PER_DAY + SECONDS_PER_DAY / 2
    ).filter(second => !isWeekend(second));

    return {
        chart: {
            result: [
                {
                    meta: { currency: 'USD', regularMarketPrice: marketPrice.close },
                    timestamp: timestamps,
                    indicators: {
                        quote: [{ close: timestamps.map(() => marketPrice.close) }],
                        adjclose: [{ adjclose: timestamps.map(() => marketPrice.adjclose) }]
                    },
                    events: url.pathname.endsWith(unsplitSymbol)
                        ? null
                        : { splits: { [splitDay]: { date: toSeconds(splitDay), numerator: 4, denominator: 1 } } }
                }
            ],
            error: null
        }
    };
};

const requestedQuotes: string[] = [];

const HttpLayer = makeRoutedFakeHttpClientLayer(url => {
    if (url.pathname.endsWith('/currencies')) {
        return [{ iso_code: CurrencyEnum.EUR }, { iso_code: CurrencyEnum.USD }, { iso_code: CurrencyEnum.GBP }];
    }
    if (url.pathname.endsWith('/rates')) {
        requestedQuotes.push(url.searchParams.get('quotes') ?? '');

        return daysBetween(url.searchParams.get('from') ?? today, url.searchParams.get('to') ?? today)
            .filter(date => date >= firstFrankfurterDay)
            .flatMap(date =>
                (url.searchParams.get('quotes') ?? CurrencyEnum.USD)
                    .split(',')
                    .map(quote => ({ date, base: CurrencyEnum.EUR, quote, rate: 1.1 }))
            );
    }

    return chartFor(url);
});

const BackfillLayer = Layer.mergeAll(WealthLayer, HistoricalMarketDataService.layer, AccountRepository.layer).pipe(
    Layer.provideMerge(TestLayer),
    Layer.provideMerge(HttpLayer)
);

const drainJobs = Effect.fnUntraced(function* () {
    const history = yield* HistoricalMarketDataService;
    const accounts = yield* AccountRepository;
    const activeAccounts = yield* accounts.getAllActiveAccounts;
    const processed: string[] = [];

    yield* history.enqueueAccounts(activeAccounts);

    let job = yield* history.claimNextJob;

    while (isDefined(job) && processed.length < 10) {
        const result = yield* history.fetchJobData(job);

        yield* history.storeJobData(job, result);
        processed.push(`${job.fromDate}..${job.toDate}`);
        job = yield* history.claimNextJob;
    }

    return processed;
});

const findEntryBases = (transactionId: number) =>
    testDb
        .select({ baseExchangeRate: TransactionEntryEntityTable.baseExchangeRate, baseAmount: TransactionEntryEntityTable.baseAmount })
        .from(TransactionEntryEntityTable)
        .where(eq(TransactionEntryEntityTable.transactionId, transactionId));

const findPrice = (instrumentId: number, priceDate: string) =>
    testDb
        .select({ price: InstrumentDailyMarketPriceEntityTable.price, adjustedPrice: InstrumentDailyMarketPriceEntityTable.adjustedPrice })
        .from(InstrumentDailyMarketPriceEntityTable)
        .where(
            and(
                eq(InstrumentDailyMarketPriceEntityTable.instrumentId, instrumentId),
                eq(InstrumentDailyMarketPriceEntityTable.priceDate, priceDate)
            )
        );

const findJobRanges = (instrumentId: number) =>
    testDb
        .select({ fromDate: InstrumentMarketDataJobEntityTable.fromDate, toDate: InstrumentMarketDataJobEntityTable.toDate })
        .from(InstrumentMarketDataJobEntityTable)
        .where(eq(InstrumentMarketDataJobEntityTable.instrumentId, instrumentId));

const seedEuroBaseRates = Effect.fnUntraced(function* (code: CurrencyEnum, rateDays: readonly string[]) {
    const historicalRates = yield* HistoricalExchangeRateRepository;
    const euro = yield* requireInstrumentByCode(CurrencyEnum.EUR);
    const currency = yield* requireInstrumentByCode(code);

    yield* setToday(today);
    yield* setDefaultInstrument(euro.id);
    yield* testDb.delete(HistoricalExchangeRateEntityTable).where(eq(HistoricalExchangeRateEntityTable.sourceInstrumentId, currency.id));
    yield* historicalRates.bulkUpsert(
        rateDays.map(rateDate => ({ sourceInstrumentId: currency.id, targetInstrumentId: euro.id, rateDate, rate: 0.9 }))
    );

    return currency;
});

const seedCashSince = Effect.fnUntraced(function* (instrumentId: number, day: string) {
    const cash = yield* testSeedService.account({ instrumentId, createdAt: at('2026-11-02') });

    yield* seedUnits({ accountId: cash.id, units: 100, day, baseInstrumentId: instrumentId, baseAmount: 100 });
});

const seedPricedLegacyStock = Effect.fnUntraced(function* (firstDay: string) {
    const dollar = yield* requireInstrumentByCode(CurrencyEnum.USD);
    const stock = yield* seedStock(unsplitSymbol, CurrencyEnum.USD);

    yield* setToday(today);
    yield* setDefaultInstrument(dollar.id);
    const holding = yield* testSeedService.account({ instrumentId: stock.id, type: AccountTypeEnum.STOCKS });

    yield* seedPrices(stock.id, dollar.id, daysBetween(firstDay, '2026-12-06'), 100);
    yield* testDb
        .update(InstrumentDailyMarketPriceEntityTable)
        .set({ adjustedPrice: null })
        .where(eq(InstrumentDailyMarketPriceEntityTable.instrumentId, stock.id));

    return { dollar, stock, holding };
});

describe('market history backfill', () => {
    it.effect('backfills prices before a trade older than a year without touching its cost or the stored balances', () =>
        Effect.gen(function* () {
            const balances = yield* AccountBalanceRepository;
            const euro = yield* requireInstrumentByCode(CurrencyEnum.EUR);
            const dollar = yield* requireInstrumentByCode(CurrencyEnum.USD);
            const stock = yield* seedStock('OLD', CurrencyEnum.USD);
            const tradeDay = '2025-07-25';
            const pricedFrom = formatUtcDay(new Date(at(today).getTime() - 364 * SECONDS_PER_DAY * 1000));

            yield* setToday(today);
            yield* setDefaultInstrument(euro.id);

            const cash = yield* testSeedService.account({ instrumentId: dollar.id });
            const holding = yield* testSeedService.account({ instrumentId: stock.id, type: AccountTypeEnum.STOCKS });
            const trade = yield* testSeedService.directTransfer({
                exchangeRate: 100,
                operatedAt: at(tradeDay),
                sourceAccountId: cash.id,
                sourceAmount: convertToMicroUnits(1000),
                sourceEntryExchangeRate: 1,
                targetAccountId: holding.id,
                targetAmount: convertToMicroUnits(10),
                toIban: null
            });
            const userCost = { baseInstrumentId: euro.id, baseAmount: convertToMicroUnits(950), baseExchangeRate: 0.95 };

            yield* testDb.update(TransactionEntryEntityTable).set(userCost).where(eq(TransactionEntryEntityTable.transactionId, trade.id));
            yield* seedPrices(stock.id, dollar.id, daysBetween(pricedFrom, today), 100);
            yield* balances.bulkUpsert(
                [...(yield* balances.getLedgerBalances([cash.id, holding.id]))].map(([accountId, amount]) => ({ accountId, amount }))
            );

            const processed = yield* drainJobs();

            expect(processed).toContain(`${tradeDay}..${formatUtcDay(new Date(Date.parse(pricedFrom) - SECONDS_PER_DAY * 1000))}`);
            expect(yield* findPrice(stock.id, tradeDay)).toStrictEqual([{ price: 90, adjustedPrice: 90 }]);
            expect(yield* findEntryBases(trade.id)).toStrictEqual([
                { baseExchangeRate: 0.95, baseAmount: convertToMicroUnits(950) },
                { baseExchangeRate: 0.95, baseAmount: convertToMicroUnits(950) }
            ]);
            yield* assertStoredBalancesMatchLedger(testDb);
        }).pipe(Effect.provide(BackfillLayer))
    );

    it.effect('keeps an opening balance cost when a new split refetches split-adjusted history', () =>
        Effect.gen(function* () {
            const events = yield* InstrumentMarketEventRepository;
            const historicalRates = yield* HistoricalExchangeRateRepository;
            const dollar = yield* requireInstrumentByCode(CurrencyEnum.USD);
            const stock = yield* seedStock('SPLIT', CurrencyEnum.USD);
            const openingDay = '2026-10-08';
            const yesterday = '2026-12-06';

            yield* setToday(today);
            yield* setDefaultInstrument(dollar.id);

            const holding = yield* testSeedService.account({ instrumentId: stock.id, type: AccountTypeEnum.STOCKS });
            const opening = yield* seedUnits({
                accountId: holding.id,
                units: 10,
                day: openingDay,
                baseInstrumentId: dollar.id,
                baseAmount: 1000,
                isAdjustment: true
            });

            yield* seedPrices(stock.id, dollar.id, daysBetween(openingDay, yesterday), 100);
            yield* historicalRates.bulkUpsert(
                daysBetween(openingDay, yesterday).map(rateDate => ({
                    sourceInstrumentId: stock.id,
                    targetInstrumentId: dollar.id,
                    rateDate,
                    rate: 100
                }))
            );

            const processed = yield* drainJobs();

            expect(processed.slice(0, 2)).toStrictEqual([`${today}..${today}`, `${openingDay}..${today}`]);
            expect((yield* events.findSplits([stock.id])).map(split => [split.eventDate, split.value])).toStrictEqual([[splitDay, 4]]);
            expect(yield* findPrice(stock.id, openingDay)).toStrictEqual([{ price: 90, adjustedPrice: 90 }]);
            expect(yield* findEntryBases(opening.transactionId)).toStrictEqual([
                { baseExchangeRate: 100, baseAmount: convertToMicroUnits(1000) }
            ]);
        }).pipe(Effect.provide(BackfillLayer))
    );

    it.effect('starts the first Yahoo job at the oldest entry, waits for an open job and does not chase a weekend gap', () =>
        Effect.gen(function* () {
            const history = yield* HistoricalMarketDataService;
            const accounts = yield* AccountRepository;
            const dollar = yield* requireInstrumentByCode(CurrencyEnum.USD);
            const stock = yield* seedStock('FIRST', CurrencyEnum.USD);
            const saturday = '2025-03-01';

            yield* setToday(today);
            yield* setDefaultInstrument(dollar.id);

            const holding = yield* testSeedService.account({ instrumentId: stock.id, type: AccountTypeEnum.STOCKS });

            yield* seedUnits({ accountId: holding.id, units: 10, day: saturday, baseInstrumentId: dollar.id, baseAmount: 1000 });
            yield* history.enqueueAccounts(yield* accounts.getAllActiveAccounts);
            yield* setToday('2026-12-08');
            yield* history.enqueueAccounts(yield* accounts.getAllActiveAccounts);

            expect(yield* findJobRanges(stock.id)).toStrictEqual([{ fromDate: saturday, toDate: today }]);

            yield* drainJobs();

            expect((yield* drainJobs()).filter(range => range.startsWith(saturday))).toStrictEqual([]);
        }).pipe(Effect.provide(BackfillLayer))
    );

    it.effect('refetches stored Yahoo history once when its rows predate adjusted prices', () =>
        Effect.gen(function* () {
            const firstDay = '2026-10-01';
            const { stock } = yield* seedPricedLegacyStock(firstDay);

            expect(yield* drainJobs()).toContain(`${firstDay}..2026-12-06`);
            expect(yield* findPrice(stock.id, firstDay)).toStrictEqual([{ price: 90, adjustedPrice: 90 }]);
            expect(yield* drainJobs()).not.toContain(`${firstDay}..2026-12-06`);
        }).pipe(Effect.provide(BackfillLayer))
    );

    it.effect('fetches the fiat history before the earliest stored rate as its own job and does not repeat a range the source lacks', () =>
        Effect.gen(function* () {
            const dollar = yield* seedEuroBaseRates(CurrencyEnum.USD, daysBetween('2026-06-01', today));
            const oldestDay = '2024-06-03';

            yield* seedCashSince(dollar.id, oldestDay);

            expect(yield* drainJobs()).toContain(`${oldestDay}..2026-05-31`);
            expect((yield* drainJobs()).filter(range => range.startsWith(oldestDay))).toStrictEqual([]);
        }).pipe(Effect.provide(BackfillLayer))
    );

    it.effect('starts fiat history at a debt opened before any entry when no rates are stored', () =>
        Effect.gen(function* () {
            const dollar = yield* seedEuroBaseRates(CurrencyEnum.USD, []);
            const openedDay = '2025-02-03';
            const debt = yield* testSeedService.account({
                instrumentId: dollar.id,
                type: AccountTypeEnum.DEBT,
                debtType: AccountDebtTypeEnum.LENT,
                targetBalance: convertToMicroUnits(500),
                createdAt: at('2026-11-02')
            });

            yield* testDb.insert(DebtEventEntityTable).values({
                debtAccountId: debt.id,
                direction: DebtEventDirectionEnum.OPEN,
                source: DebtEventSourceEnum.MANUAL,
                amount: convertToMicroUnits(500),
                operatedAt: at(openedDay)
            });

            expect(yield* drainJobs()).toContain(`${openedDay}..${today}`);
        }).pipe(Effect.provide(BackfillLayer))
    );

    it.effect('backfills the window for a currency whose only stored rate is today', () =>
        Effect.gen(function* () {
            const dollar = yield* seedEuroBaseRates(CurrencyEnum.USD, [today]);

            yield* seedCashSince(dollar.id, '2026-09-07');

            expect(yield* drainJobs()).toContain('2025-12-08..2026-12-06');
        }).pipe(Effect.provide(BackfillLayer))
    );

    it.effect('backfills the window when an old rate sits before it and the next one only near today', () =>
        Effect.gen(function* () {
            const dollar = yield* seedEuroBaseRates(CurrencyEnum.USD, ['2025-06-01', ...daysBetween('2026-12-01', today)]);

            yield* seedCashSince(dollar.id, '2026-09-07');

            expect(yield* drainJobs()).toContain(`2025-12-08..${today}`);
        }).pipe(Effect.provide(BackfillLayer))
    );

    it.effect('keeps leading fiat jobs per currency so a completed dollar job does not block pounds', () =>
        Effect.gen(function* () {
            const dollar = yield* seedEuroBaseRates(CurrencyEnum.USD, daysBetween('2026-06-01', today));
            const pound = yield* seedEuroBaseRates(CurrencyEnum.GBP, daysBetween('2026-06-01', today));
            const oldestDay = '2024-06-03';

            yield* seedCashSince(dollar.id, oldestDay);

            expect(yield* drainJobs()).toContain(`${oldestDay}..2026-05-31`);

            yield* seedCashSince(pound.id, oldestDay);
            requestedQuotes.length = 0;

            expect(yield* drainJobs()).toContain(`${oldestDay}..2026-05-31`);
            expect(requestedQuotes).toContain(CurrencyEnum.GBP);
            expect(yield* findJobRanges(pound.id)).toContainEqual({ fromDate: oldestDay, toDate: '2026-05-31' });
        }).pipe(Effect.provide(BackfillLayer))
    );

    it.effect('fetches a queued currency backfill after the only account holding that currency is archived', () =>
        Effect.gen(function* () {
            const history = yield* HistoricalMarketDataService;
            const accounts = yield* AccountRepository;
            const pound = yield* seedEuroBaseRates(CurrencyEnum.GBP, daysBetween('2026-06-01', today));
            const oldestDay = '2024-06-03';

            yield* seedCashSince(pound.id, oldestDay);
            yield* history.enqueueAccounts(yield* accounts.getAllActiveAccounts);
            yield* testDb
                .update(AccountEntityTable)
                .set({ deletedAt: at(today) })
                .where(eq(AccountEntityTable.instrumentId, pound.id));
            requestedQuotes.length = 0;

            expect(yield* drainJobs()).toContain(`${oldestDay}..2026-05-31`);
            expect(requestedQuotes).toContain(CurrencyEnum.GBP);
        }).pipe(Effect.provide(BackfillLayer))
    );

    it.effect('refetches a NULL adjusted price only over its own stored range, never again for a day the source omits', () =>
        Effect.gen(function* () {
            const { stock } = yield* seedPricedLegacyStock('2026-10-01');
            const saturday = '2026-10-03';

            yield* testDb
                .update(InstrumentDailyMarketPriceEntityTable)
                .set({ adjustedPrice: 100 })
                .where(
                    and(
                        eq(InstrumentDailyMarketPriceEntityTable.instrumentId, stock.id),
                        ne(InstrumentDailyMarketPriceEntityTable.priceDate, saturday)
                    )
                );

            expect(yield* drainJobs()).toContain(`${saturday}..${saturday}`);

            yield* setToday('2026-12-08');

            expect((yield* drainJobs()).filter(range => range.startsWith('2026-10-0'))).toStrictEqual([]);
        }).pipe(Effect.provide(BackfillLayer))
    );

    it.effect('refreshes NULL adjusted prices once even when a completed ordinary job already covers them, without revaluing entries', () =>
        Effect.gen(function* () {
            const firstDay = '2026-10-01';
            const { dollar, stock, holding } = yield* seedPricedLegacyStock(firstDay);
            const opening = yield* seedUnits({
                accountId: holding.id,
                units: 10,
                day: '2026-10-05',
                baseInstrumentId: dollar.id,
                baseAmount: 1000,
                isAdjustment: true
            });

            yield* Effect.flatMap(HistoricalExchangeRateRepository, rates =>
                rates.bulkUpsert(
                    daysBetween(firstDay, '2026-12-06').map(rateDate => ({
                        sourceInstrumentId: stock.id,
                        targetInstrumentId: dollar.id,
                        rateDate,
                        rate: 100
                    }))
                )
            );

            yield* testDb.insert(InstrumentMarketDataJobEntityTable).values({
                instrumentId: stock.id,
                quoteInstrumentId: dollar.id,
                fromDate: '2026-09-01',
                toDate: today,
                status: InstrumentMarketDataJobStatusEnum.COMPLETED
            });

            expect((yield* drainJobs()).filter(range => range === `${firstDay}..2026-12-06`)).toHaveLength(1);
            expect(yield* findPrice(stock.id, firstDay)).toStrictEqual([{ price: 90, adjustedPrice: 90 }]);
            expect((yield* findEntryBases(opening.transactionId)).map(entry => entry.baseAmount)).toStrictEqual([
                convertToMicroUnits(1000)
            ]);
            expect(yield* drainJobs()).not.toContain(`${firstDay}..2026-12-06`);
        }).pipe(Effect.provide(BackfillLayer))
    );
});
