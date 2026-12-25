import { vi } from 'bun:test';

import {
    AccountTypeEnum,
    CurrencyEnum,
    HistoricalExchangeRateEntityTable,
    InstrumentDailyMarketPriceEntityTable,
    InstrumentMarketEventTypeEnum,
    InstrumentPriceProviderEnum,
    InstrumentRepository,
    InstrumentTypeEnum,
    TransactionEntryEntityTable
} from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as TestClock from 'effect/testing/TestClock';

import { HistoricalExchangeRateRepository } from '../src/historical-exchange-rate/repository/historical-exchange-rate.repository';
import { MARKET_DATA_JOB_MAX_ATTEMPTS } from '../src/market-data/constant/market-data-job-retry.constant';
import { InstrumentDailyMarketPriceRepository } from '../src/market-data/repository/instrument-daily-market-price.repository';
import { InstrumentMarketDataJobRepository } from '../src/market-data/repository/instrument-market-data-job.repository';
import { HistoricalMarketDataService } from '../src/market-data/service/historical-market-data.service';
import { YahooMarketDataService } from '../src/market-data/service/yahoo-market-data.service';
import { buildHistoricalRateInputs } from '../src/market-data/utils/build-historical-rate-inputs.util';

import {
    makeRoutedFakeHttpClientLayer,
    requireInstrumentByCode,
    setDefaultInstrument,
    TestLayer,
    testDb,
    testSeedService
} from './test-context';
import { daysBetween, seedPrices, seedSplit, seedStock, seedUnits, setToday, WealthLayer } from './wealth-test-kit';

import type { InstrumentMarketDataJobEntityInterface } from '@budgie/contracts';

const today = '2026-11-06';
const requestedUrls: URL[] = [];
const toSeconds = (moment: string) => Date.parse(moment) / 1000;

const HttpLayer = makeRoutedFakeHttpClientLayer(url => {
    requestedUrls.push(url);

    if (url.pathname.endsWith('/market_chart/range')) {
        return { prices: [[Date.parse('2025-06-02T00:00:00Z'), 5]], market_caps: [], total_volumes: [] };
    }

    return {
        chart: {
            result: [
                {
                    meta: { currency: 'USD', gmtoffset: -18_000 },
                    timestamp: [toSeconds('2026-11-02T14:30:00Z'), toSeconds('2026-11-03T14:30:00Z')],
                    indicators: { quote: [{ close: [10, 11] }], adjclose: [{}] },
                    events: url.searchParams.get('period1') === String(toSeconds('2026-11-02T00:00:00Z')) ? { splits: null } : null
                }
            ],
            error: null
        }
    };
});

const StoreLayer = Layer.mergeAll(
    WealthLayer,
    HistoricalMarketDataService.layer,
    InstrumentMarketDataJobRepository.layer,
    YahooMarketDataService.layer
).pipe(Layer.provideMerge(TestLayer), Layer.provideMerge(HttpLayer));

const findEntryRate = (transactionId: number) =>
    testDb
        .select({ baseExchangeRate: TransactionEntryEntityTable.baseExchangeRate })
        .from(TransactionEntryEntityTable)
        .where(eq(TransactionEntryEntityTable.transactionId, transactionId))
        .get();

const seedHeldStock = Effect.fnUntraced(function* (symbol: string, entryDays: readonly string[], firstDay: string = '2026-11-01') {
    const historicalRates = yield* HistoricalExchangeRateRepository;
    const dollar = yield* requireInstrumentByCode(CurrencyEnum.USD);
    const stock = yield* seedStock(symbol, CurrencyEnum.USD);
    const account = yield* testSeedService.account({ instrumentId: stock.id, type: AccountTypeEnum.STOCKS });

    yield* setToday(today);
    yield* setDefaultInstrument(dollar.id);
    yield* seedPrices(stock.id, dollar.id, daysBetween(firstDay, today), 100);
    yield* historicalRates.bulkUpsert(
        buildHistoricalRateInputs(
            daysBetween(firstDay, today).map(priceDate => ({
                instrumentId: stock.id,
                quoteInstrumentId: dollar.id,
                priceDate,
                price: 100
            }))
        )
    );
    const entries = yield* Effect.forEach(entryDays, day =>
        seedUnits({ accountId: account.id, units: 10, day, baseInstrumentId: dollar.id, baseAmount: 1000 })
    );

    return { dollar, stock, entries };
});

const buildJobPrices = (job: InstrumentMarketDataJobEntityInterface, price: number) =>
    daysBetween(job.fromDate, job.toDate).map(priceDate => ({
        instrumentId: job.instrumentId,
        quoteInstrumentId: job.quoteInstrumentId,
        priceDate,
        price,
        adjustedPrice: price,
        marketCap: null,
        volume: null,
        source: 'test'
    }));

const storeJobAtPrice = (job: InstrumentMarketDataJobEntityInterface, price: number) =>
    Effect.flatMap(HistoricalMarketDataService, history =>
        history.storeJobData(job, {
            prices: buildJobPrices(job, price),
            rates: buildHistoricalRateInputs(buildJobPrices(job, price)),
            unsupportedInstruments: []
        })
    );

const storeClaimedJob = Effect.fnUntraced(function* (stockId: number, splitDays: readonly string[]) {
    const history = yield* HistoricalMarketDataService;
    const job = yield* Effect.flatMap(history.claimNextJob, Effect.fromNullishOr);
    const prices = buildJobPrices(job, 90);
    const events = splitDays.map(eventDate => ({
        instrumentId: stockId,
        type: InstrumentMarketEventTypeEnum.SPLIT,
        eventDate,
        value: 4,
        source: 'test'
    }));

    yield* history.storeJobData(job, { prices, rates: buildHistoricalRateInputs(prices), unsupportedInstruments: [], events });
});

describe('market data store', () => {
    it.effect('requests UTC day boundaries and dates Yahoo rows by exchange day in any time zone, without adjclose or events', () =>
        Effect.gen(function* () {
            const yahoo = yield* YahooMarketDataService;
            const dollar = yield* requireInstrumentByCode(CurrencyEnum.USD);
            const stock = yield* seedStock('ZONE', CurrencyEnum.USD);

            requestedUrls.length = 0;
            vi.stubEnv('TZ', 'Pacific/Kiritimati');
            const { prices } = yield* yahoo
                .fetchDailyPrices(stock, { quoteInstrumentId: dollar.id, fromDate: '2026-11-02', toDate: '2026-11-03' })
                .pipe(Effect.ensuring(Effect.sync(() => vi.unstubAllEnvs())));
            const missingEvents = yield* yahoo.fetchDailyPrices(stock, {
                quoteInstrumentId: dollar.id,
                fromDate: '2026-11-03',
                toDate: '2026-11-03'
            });

            vi.stubEnv('TZ', 'America/New_York');
            yield* yahoo
                .fetchDailyPrices(stock, { quoteInstrumentId: dollar.id, fromDate: '2026-11-01', toDate: '2026-11-01' })
                .pipe(Effect.ensuring(Effect.sync(() => vi.unstubAllEnvs())));

            expect(requestedUrls.map(url => [url.searchParams.get('period1'), url.searchParams.get('period2')]).at(0)).toStrictEqual([
                String(toSeconds('2026-11-02T00:00:00Z')),
                String(toSeconds('2026-11-04T00:00:00Z'))
            ]);
            expect(prices.map(price => [price.priceDate, price.price, price.adjustedPrice])).toStrictEqual([
                ['2026-11-02', 10, 10],
                ['2026-11-03', 11, 11]
            ]);
            expect(missingEvents.events).toStrictEqual([]);
            expect(requestedUrls.at(2)?.searchParams.get('period2')).toBe(String(toSeconds('2026-11-02T00:00:00Z')));
        }).pipe(Effect.provide(StoreLayer))
    );

    it.effect('skips revaluing entries before a split the same job inserts', () =>
        Effect.gen(function* () {
            const jobs = yield* InstrumentMarketDataJobRepository;
            const { dollar, stock, entries } = yield* seedHeldStock('NEWSPLIT', ['2026-11-02', '2026-11-04']);

            yield* jobs.enqueueMany([{ instrumentId: stock.id, quoteInstrumentId: dollar.id, fromDate: '2026-11-01', toDate: today }]);
            yield* storeClaimedJob(stock.id, ['2026-11-03']);

            expect(yield* findEntryRate(entries[0]?.transactionId ?? 0)).toStrictEqual({ baseExchangeRate: 100 });
            expect(yield* findEntryRate(entries[1]?.transactionId ?? 0)).toStrictEqual({ baseExchangeRate: 90 });
        }).pipe(Effect.provide(StoreLayer))
    );

    it.effect('revalues entries when an ordinary job is retried over prices it already stored, but never for a refetch', () =>
        Effect.gen(function* () {
            const jobs = yield* InstrumentMarketDataJobRepository;
            const ordinary = yield* seedHeldStock('RETRY', ['2026-11-02']);
            const refetched = yield* seedHeldStock('REFETCH', ['2026-11-02']);

            yield* jobs.enqueueMany([
                { instrumentId: ordinary.stock.id, quoteInstrumentId: ordinary.dollar.id, fromDate: '2026-11-01', toDate: today }
            ]);
            yield* storeClaimedJob(ordinary.stock.id, []);
            yield* jobs.enqueueRefetches([
                { instrumentId: refetched.stock.id, quoteInstrumentId: refetched.dollar.id, fromDate: '2026-11-01', toDate: today }
            ]);
            yield* storeClaimedJob(refetched.stock.id, []);

            expect(yield* findEntryRate(ordinary.entries[0]?.transactionId ?? 0)).toStrictEqual({ baseExchangeRate: 90 });
            expect(yield* findEntryRate(refetched.entries[0]?.transactionId ?? 0)).toStrictEqual({ baseExchangeRate: 100 });
        }).pipe(Effect.provide(StoreLayer))
    );

    it.effect('ignores a stale ordinary worker after a refetch reset, leaving refetched prices and entry costs untouched', () =>
        Effect.gen(function* () {
            const jobs = yield* InstrumentMarketDataJobRepository;
            const history = yield* HistoricalMarketDataService;
            const prices = yield* InstrumentDailyMarketPriceRepository;
            const { dollar, stock, entries } = yield* seedHeldStock('STALE', ['2026-11-02']);
            const range = { instrumentId: stock.id, quoteInstrumentId: dollar.id, fromDate: '2026-11-01', toDate: today };
            const claim = Effect.flatMap(history.claimNextJob, Effect.fromNullishOr);

            yield* jobs.enqueueMany([range]);
            const staleClaim = yield* claim;

            yield* TestClock.adjust('6 minutes');
            yield* storeJobAtPrice(yield* claim, 90);
            yield* jobs.enqueueRefetches([range]);
            yield* storeJobAtPrice(yield* claim, 80);
            yield* storeJobAtPrice(staleClaim, 70);

            expect((yield* prices.findLatest(stock.id, dollar.id))?.price).toBe(80);
            expect(yield* findEntryRate(entries[0]?.transactionId ?? 0)).toStrictEqual({ baseExchangeRate: 90 });
        }).pipe(Effect.provide(StoreLayer))
    );

    it.effect('reopens a completed refetch when the same range is requested again', () =>
        Effect.gen(function* () {
            const jobs = yield* InstrumentMarketDataJobRepository;
            const history = yield* HistoricalMarketDataService;
            const { dollar, stock } = yield* seedHeldStock('REOPEN', []);
            const refetch = { instrumentId: stock.id, quoteInstrumentId: dollar.id, fromDate: '2026-11-01', toDate: today };

            yield* jobs.enqueueRefetches([refetch]);
            yield* storeClaimedJob(stock.id, []);
            yield* jobs.enqueueRefetches([refetch]);

            expect(yield* history.claimNextJob).toMatchObject({ ...refetch, isRefetch: true });
        }).pipe(Effect.provide(StoreLayer))
    );

    it.effect('upserts more rows than SQLite binds in one statement', () =>
        Effect.gen(function* () {
            const historicalRates = yield* HistoricalExchangeRateRepository;
            const dollar = yield* requireInstrumentByCode(CurrencyEnum.USD);
            const stock = yield* seedStock('BULK', CurrencyEnum.USD);
            const days = daysBetween('2001-01-01', '2025-12-31');

            yield* historicalRates.bulkUpsert(
                days.map(rateDate => ({ sourceInstrumentId: stock.id, targetInstrumentId: dollar.id, rateDate, rate: 0.9 }))
            );

            expect(
                yield* testDb
                    .select({ rateDate: HistoricalExchangeRateEntityTable.rateDate })
                    .from(HistoricalExchangeRateEntityTable)
                    .where(eq(HistoricalExchangeRateEntityTable.sourceInstrumentId, stock.id))
            ).toHaveLength(days.length);
        }).pipe(Effect.provide(StoreLayer))
    );

    it.effect('keeps a stored adjusted price but not other fields when a later batch has none', () =>
        Effect.gen(function* () {
            const prices = yield* InstrumentDailyMarketPriceRepository;
            const dollar = yield* requireInstrumentByCode(CurrencyEnum.USD);
            const stock = yield* seedStock('KEEP', CurrencyEnum.USD);
            const price = {
                instrumentId: stock.id,
                quoteInstrumentId: dollar.id,
                priceDate: today,
                source: 'test',
                marketCap: null,
                volume: null
            };

            yield* prices.bulkUpsert([{ ...price, price: 50, adjustedPrice: 25, marketCap: 5 }]);
            yield* prices.bulkUpsert([{ ...price, price: 60 }]);

            expect(
                yield* testDb
                    .select({
                        price: InstrumentDailyMarketPriceEntityTable.price,
                        adjustedPrice: InstrumentDailyMarketPriceEntityTable.adjustedPrice,
                        marketCap: InstrumentDailyMarketPriceEntityTable.marketCap
                    })
                    .from(InstrumentDailyMarketPriceEntityTable)
                    .where(eq(InstrumentDailyMarketPriceEntityTable.instrumentId, stock.id))
            ).toStrictEqual([{ price: 60, adjustedPrice: 25, marketCap: null }]);
        }).pipe(Effect.provide(StoreLayer))
    );

    it.effect('leaves entries alone when a backfill job ends before an already stored split', () =>
        Effect.gen(function* () {
            const jobs = yield* InstrumentMarketDataJobRepository;
            const { dollar, stock, entries } = yield* seedHeldStock('BEFORE', ['2026-11-02']);

            yield* seedSplit(stock.id, '2026-11-05', 4);
            yield* jobs.enqueueMany([
                { instrumentId: stock.id, quoteInstrumentId: dollar.id, fromDate: '2026-11-01', toDate: '2026-11-04' }
            ]);
            yield* storeClaimedJob(stock.id, []);

            expect(yield* findEntryRate(entries[0]?.transactionId ?? 0)).toStrictEqual({ baseExchangeRate: 100 });
        }).pipe(Effect.provide(StoreLayer))
    );

    it.effect('revalues only entries after the latest split in a first full-history job spanning two splits', () =>
        Effect.gen(function* () {
            const jobs = yield* InstrumentMarketDataJobRepository;
            const entryDays = ['2026-03-02', '2026-06-01', '2026-09-01'];
            const { dollar, stock, entries } = yield* seedHeldStock('TWOSPLIT', entryDays, '2026-03-01');

            yield* jobs.enqueueMany([{ instrumentId: stock.id, quoteInstrumentId: dollar.id, fromDate: '2026-03-01', toDate: today }]);
            yield* storeClaimedJob(stock.id, ['2026-04-01', '2026-08-03']);

            expect(yield* Effect.forEach(entries, entry => findEntryRate(entry.transactionId))).toStrictEqual([
                { baseExchangeRate: 100 },
                { baseExchangeRate: 100 },
                { baseExchangeRate: 90 }
            ]);
        }).pipe(Effect.provide(StoreLayer))
    );

    it.effect('does not reopen a refetch that discovers a split, nor reset one that exhausted its attempts', () =>
        Effect.gen(function* () {
            const jobs = yield* InstrumentMarketDataJobRepository;
            const history = yield* HistoricalMarketDataService;
            const discovering = yield* seedHeldStock('SELF', []);
            const exhausted = yield* seedHeldStock('TIRED', []);
            const exhaustedRefetch = {
                instrumentId: exhausted.stock.id,
                quoteInstrumentId: exhausted.dollar.id,
                fromDate: '2026-11-01',
                toDate: today
            };

            yield* jobs.enqueueRefetches([
                { instrumentId: discovering.stock.id, quoteInstrumentId: discovering.dollar.id, fromDate: '2026-11-01', toDate: today }
            ]);
            yield* storeClaimedJob(discovering.stock.id, ['2026-11-03']);

            expect(yield* history.claimNextJob).toBeUndefined();

            yield* jobs.enqueueRefetches([exhaustedRefetch]);

            for (let attempt = 0; attempt < MARKET_DATA_JOB_MAX_ATTEMPTS; attempt += 1) {
                const attemptJob = yield* Effect.flatMap(history.claimNextJob, Effect.fromNullishOr);

                yield* jobs.markFailed(attemptJob, 'unavailable');
            }

            yield* jobs.enqueueRefetches([exhaustedRefetch]);

            expect(yield* history.claimNextJob).toBeUndefined();
        }).pipe(Effect.provide(StoreLayer))
    );

    it.effect('limits a CoinGecko request to the data window of the injected clock', () =>
        Effect.gen(function* () {
            const jobs = yield* InstrumentMarketDataJobRepository;
            const history = yield* HistoricalMarketDataService;
            const dollar = yield* requireInstrumentByCode(CurrencyEnum.USD);
            const coin = yield* Effect.flatMap(InstrumentRepository, instruments =>
                instruments.create({
                    code: 'WINDOWCOIN',
                    name: 'Window coin',
                    symbol: 'WCN',
                    type: InstrumentTypeEnum.CRYPTO,
                    priceProvider: InstrumentPriceProviderEnum.COINGECKO,
                    providerInstrumentId: 'window-coin'
                })
            );

            yield* setToday('2025-12-31');
            yield* jobs.enqueueMany([
                { instrumentId: coin.id, quoteInstrumentId: dollar.id, fromDate: '2024-06-01', toDate: '2025-12-31' }
            ]);
            requestedUrls.length = 0;
            const job = yield* Effect.flatMap(history.claimNextJob, Effect.fromNullishOr);

            yield* history.fetchJobData(job);

            expect(requestedUrls.at(0)?.searchParams.get('from')).toBe(String(toSeconds('2025-01-01T00:00:00Z')));
        }).pipe(Effect.provide(StoreLayer))
    );

    it.effect('batches recent prices per pair with ROW_NUMBER matching findRecent and skips missing or deleted rows', () =>
        Effect.gen(function* () {
            const prices = yield* InstrumentDailyMarketPriceRepository;
            const dollar = yield* requireInstrumentByCode(CurrencyEnum.USD);
            const stockA = yield* seedStock('PAIR_A', CurrencyEnum.USD);
            const stockB = yield* seedStock('PAIR_B', CurrencyEnum.USD);
            const stockMissing = yield* seedStock('PAIR_MISS', CurrencyEnum.USD);
            const buildRow = (instrumentId: number, priceDate: string, price: number) => ({
                instrumentId,
                quoteInstrumentId: dollar.id,
                priceDate,
                price,
                marketCap: null,
                volume: null,
                source: 'test'
            });

            yield* prices.bulkUpsert([
                buildRow(stockA.id, '2026-11-01', 10),
                buildRow(stockA.id, '2026-11-02', 20),
                buildRow(stockA.id, '2026-11-03', 30),
                buildRow(stockA.id, '2026-11-04', 40),
                buildRow(stockB.id, '2026-11-02', 50),
                buildRow(stockB.id, '2026-11-05', 99)
            ]);
            yield* testDb
                .update(InstrumentDailyMarketPriceEntityTable)
                .set({ deletedAt: new Date() })
                .where(eq(InstrumentDailyMarketPriceEntityTable.priceDate, '2026-11-05'));

            const byPairs = yield* prices.findRecentByPairs(
                [
                    [stockA.id, dollar.id],
                    [stockB.id, dollar.id],
                    [stockMissing.id, dollar.id],
                    [stockA.id, dollar.id]
                ],
                2
            );
            const expectedA = yield* prices.findRecent(stockA.id, dollar.id, 2);
            const expectedB = yield* prices.findRecent(stockB.id, dollar.id, 2);
            const expectedMissing = yield* prices.findRecent(stockMissing.id, dollar.id, 2);

            expect(byPairs.get(`${stockA.id}:${dollar.id}`)).toStrictEqual(expectedA);
            expect(byPairs.get(`${stockB.id}:${dollar.id}`)).toStrictEqual(expectedB);
            expect(byPairs.has(`${stockMissing.id}:${dollar.id}`)).toBe(false);
            expect(expectedMissing).toStrictEqual([]);
            expect((yield* prices.findRecentByPairs([], 2)).size).toBe(0);
        }).pipe(Effect.provide(StoreLayer))
    );
});
