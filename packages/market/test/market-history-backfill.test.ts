import { assertStoredBalancesMatchLedger } from '@budgie-at/test-kit';
import {
    AccountBalanceRepository,
    AccountRepository,
    AccountTypeEnum,
    convertToMicroUnits,
    CurrencyEnum,
    InstrumentDailyMarketPriceEntityTable,
    TransactionEntryEntityTable
} from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import { and, eq } from 'drizzle-orm';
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
const toSeconds = (day: string) => Date.parse(`${day}T12:00:00.000Z`) / 1000;

const chartFor = (url: URL) => {
    const firstSecond = Number(url.searchParams.get('period1'));
    const lastSecond = Number(url.searchParams.get('period2'));
    const timestamps = Array.from(
        { length: Math.max(Math.ceil((lastSecond - firstSecond) / SECONDS_PER_DAY), 0) },
        (_day, index) => firstSecond + index * SECONDS_PER_DAY + SECONDS_PER_DAY / 2
    );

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
                    events: { splits: { [splitDay]: { date: toSeconds(splitDay), numerator: 4, denominator: 1 } } }
                }
            ],
            error: null
        }
    };
};

const HttpLayer = makeRoutedFakeHttpClientLayer(url => {
    if (url.pathname.endsWith('/currencies')) {
        return [{ iso_code: CurrencyEnum.EUR }, { iso_code: CurrencyEnum.USD }];
    }
    if (url.pathname.endsWith('/rates')) {
        return daysBetween(url.searchParams.get('from') ?? today, url.searchParams.get('to') ?? today).map(date => ({
            date,
            base: CurrencyEnum.EUR,
            quote: CurrencyEnum.USD,
            rate: 1.1
        }));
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
});
