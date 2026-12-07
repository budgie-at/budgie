import {
    AccountTypeEnum,
    CurrencyEnum,
    HistoricalExchangeRateEntityTable,
    InstrumentDailyMarketPriceEntityTable,
    InstrumentMarketEventTypeEnum,
    TransactionEntryEntityTable
} from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import { vi } from 'vitest';

import { HistoricalExchangeRateRepository } from '../src/historical-exchange-rate/repository/historical-exchange-rate.repository';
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
import { daysBetween, seedPrices, seedStock, seedUnits, setToday, WealthLayer } from './wealth-test-kit';

const today = '2026-11-06';
const requestedUrls: URL[] = [];
const toSeconds = (moment: string) => Date.parse(moment) / 1000;

const HttpLayer = makeRoutedFakeHttpClientLayer(url => {
    requestedUrls.push(url);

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

const seedHeldStock = Effect.fnUntraced(function* (symbol: string, entryDays: readonly string[]) {
    const historicalRates = yield* HistoricalExchangeRateRepository;
    const dollar = yield* requireInstrumentByCode(CurrencyEnum.USD);
    const stock = yield* seedStock(symbol, CurrencyEnum.USD);
    const account = yield* testSeedService.account({ instrumentId: stock.id, type: AccountTypeEnum.STOCKS });

    yield* setToday(today);
    yield* setDefaultInstrument(dollar.id);
    yield* seedPrices(stock.id, dollar.id, daysBetween('2026-11-01', today), 100);
    yield* historicalRates.bulkUpsert(
        buildHistoricalRateInputs(
            daysBetween('2026-11-01', today).map(priceDate => ({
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

const storeClaimedJob = Effect.fnUntraced(function* (stockId: number, dollarId: number, splitDay: string | null) {
    const history = yield* HistoricalMarketDataService;
    const job = yield* Effect.flatMap(history.claimNextJob, Effect.fromNullishOr);
    const prices = daysBetween(job.fromDate, job.toDate).map(priceDate => ({
        instrumentId: stockId,
        quoteInstrumentId: dollarId,
        priceDate,
        price: 90,
        adjustedPrice: 90,
        marketCap: null,
        volume: null,
        source: 'test'
    }));
    const events =
        splitDay === null
            ? []
            : [{ instrumentId: stockId, type: InstrumentMarketEventTypeEnum.SPLIT, eventDate: splitDay, value: 4, source: 'test' }];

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

            expect(requestedUrls.map(url => [url.searchParams.get('period1'), url.searchParams.get('period2')]).at(0)).toStrictEqual([
                String(toSeconds('2026-11-02T00:00:00Z')),
                String(toSeconds('2026-11-04T00:00:00Z'))
            ]);
            expect(prices.map(price => [price.priceDate, price.price, price.adjustedPrice])).toStrictEqual([
                ['2026-11-02', 10, 10],
                ['2026-11-03', 11, 11]
            ]);
            expect(missingEvents.events).toStrictEqual([]);
        }).pipe(Effect.provide(StoreLayer))
    );

    it.effect('skips revaluing entries before a split the same job inserts', () =>
        Effect.gen(function* () {
            const jobs = yield* InstrumentMarketDataJobRepository;
            const { dollar, stock, entries } = yield* seedHeldStock('NEWSPLIT', ['2026-11-02', '2026-11-04']);

            yield* jobs.enqueueMany([{ instrumentId: stock.id, quoteInstrumentId: dollar.id, fromDate: '2026-11-01', toDate: today }]);
            yield* storeClaimedJob(stock.id, dollar.id, '2026-11-03');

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
            yield* storeClaimedJob(ordinary.stock.id, ordinary.dollar.id, null);
            yield* jobs.enqueueRefetches([
                { instrumentId: refetched.stock.id, quoteInstrumentId: refetched.dollar.id, fromDate: '2026-11-01', toDate: today }
            ]);
            yield* storeClaimedJob(refetched.stock.id, refetched.dollar.id, null);

            expect(yield* findEntryRate(ordinary.entries[0]?.transactionId ?? 0)).toStrictEqual({ baseExchangeRate: 90 });
            expect(yield* findEntryRate(refetched.entries[0]?.transactionId ?? 0)).toStrictEqual({ baseExchangeRate: 100 });
        }).pipe(Effect.provide(StoreLayer))
    );

    it.effect('reopens a completed refetch when the same range is requested again', () =>
        Effect.gen(function* () {
            const jobs = yield* InstrumentMarketDataJobRepository;
            const history = yield* HistoricalMarketDataService;
            const { dollar, stock } = yield* seedHeldStock('REOPEN', []);
            const refetch = { instrumentId: stock.id, quoteInstrumentId: dollar.id, fromDate: '2026-11-01', toDate: today };

            yield* jobs.enqueueRefetches([refetch]);
            yield* storeClaimedJob(stock.id, dollar.id, null);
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

    it.effect('keeps a stored adjusted price when a later batch has none', () =>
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

            yield* prices.bulkUpsert([{ ...price, price: 50, adjustedPrice: 25 }]);
            yield* prices.bulkUpsert([{ ...price, price: 60 }]);

            expect(
                yield* testDb
                    .select({
                        price: InstrumentDailyMarketPriceEntityTable.price,
                        adjustedPrice: InstrumentDailyMarketPriceEntityTable.adjustedPrice
                    })
                    .from(InstrumentDailyMarketPriceEntityTable)
                    .where(eq(InstrumentDailyMarketPriceEntityTable.instrumentId, stock.id))
            ).toStrictEqual([{ price: 60, adjustedPrice: 25 }]);
        }).pipe(Effect.provide(StoreLayer))
    );
});
