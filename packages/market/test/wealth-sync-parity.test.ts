import {
    AccountBalanceRepository,
    AccountDebtTypeEnum,
    AccountTypeEnum,
    CurrencyEnum,
    Db,
    DebtEventDirectionEnum,
    DebtEventEntityTable,
    DebtEventSourceEnum,
    ExchangeRateEntityTable,
    HistoricalExchangeRateEntityTable,
    InstrumentDailyMarketPriceEntityTable,
    InstrumentPriceProviderEnum,
    InstrumentRepository,
    InstrumentTypeEnum,
    TransactionTypeEnum,
    convertToMicroUnits
} from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined } from '@rnw-community/shared';

import { dayToEpochDay } from '../src/@generic/utils/day-to-epoch-day.util';
import { ExchangeRateRepository } from '../src/exchange-rate/repository/exchange-rate.repository';
import { HistoricalExchangeRateRepository } from '../src/historical-exchange-rate/repository/historical-exchange-rate.repository';
import { CRYPTO_PRICE_CARRY_DAYS } from '../src/valuation/constant/price-carry-days.constant';
import { DailyValuationService } from '../src/valuation/service/daily-valuation.service';
import { WealthSeriesService } from '../src/wealth/service/wealth-series.service';

import { TestLayer, requireInstrumentByCode, testDb, testSeedService } from './test-context';
import { WealthLayer, at, daysBetween, seedPrices, seedSplit, seedStock, seedUnits, setToday } from './wealth-test-kit';

const ParityLayer = Layer.mergeAll(WealthLayer, DailyValuationService.layer).pipe(Layer.provideMerge(TestLayer));

const FROM_DAY = '2026-02-01';
const TO_DAY = '2026-03-31';
const POST_TODAY = '2026-04-10';

const clearAllMarketRates = Effect.gen(function* () {
    yield* Db.query(db => db.delete(HistoricalExchangeRateEntityTable));
    yield* Db.query(db => db.delete(InstrumentDailyMarketPriceEntityTable));
    yield* Db.query(db => db.delete(ExchangeRateEntityTable));
});

const seedRateRange = (sourceInstrumentId: number, targetInstrumentId: number, days: readonly string[], rate: number) =>
    Effect.flatMap(HistoricalExchangeRateRepository, repository =>
        repository.bulkUpsert(days.map(rateDate => ({ sourceInstrumentId, targetInstrumentId, rateDate, rate })))
    );

const expectVectorMatchesScalar = (vector: Float64Array | null, scalars: readonly (number | null)[]) => {
    for (let index = 0; index < scalars.length; index += 1) {
        const expected = scalars[index];
        const rawValue = isDefined(vector) ? vector[index] : Number.NaN;
        const actual = Number.isNaN(rawValue) ? null : rawValue;

        if (isDefined(expected)) {
            expect(actual).toBeCloseTo(expected, 10);
        } else {
            expect(actual).toBeNull();
        }
    }
};

const expectMaskMatchesScalar = (mask: Uint8Array | null, scalars: readonly boolean[]) => {
    expect(scalars.map((_, index) => (isDefined(mask) ? mask[index] !== 0 : true))).toStrictEqual(scalars);
};

describe('wealth sync parity', () => {
    it.effect('keeps sync and Effect valuation in exact parity across all asset classes', () =>
        Effect.gen(function* () {
            yield* clearAllMarketRates;
            yield* setToday(TO_DAY);

            const uah = yield* requireInstrumentByCode(CurrencyEnum.UAH);
            const eur = yield* requireInstrumentByCode(CurrencyEnum.EUR);
            const pln = yield* requireInstrumentByCode('PLN');
            const usd = yield* requireInstrumentByCode(CurrencyEnum.USD);
            const gbp = yield* requireInstrumentByCode('GBP');
            const chf = yield* requireInstrumentByCode('CHF');
            const cad = yield* requireInstrumentByCode('CAD');
            const usdc = yield* requireInstrumentByCode('USDC');
            const btc = yield* requireInstrumentByCode('BTC');
            const usdt = yield* requireInstrumentByCode('USDT');
            const fund = yield* Effect.flatMap(InstrumentRepository, instruments =>
                instruments.create({
                    code: 'INZHUR:PARITY',
                    name: 'Parity Fund',
                    symbol: 'PF',
                    type: InstrumentTypeEnum.FUND,
                    priceProvider: InstrumentPriceProviderEnum.INZHUR,
                    providerInstrumentId: 'PARITY',
                    quoteInstrumentId: uah.id
                })
            );
            const stock = yield* seedStock('PARITY', CurrencyEnum.USD);

            yield* seedRateRange(eur.id, uah.id, daysBetween('2026-01-15', '2026-02-28'), 42);
            yield* seedRateRange(eur.id, uah.id, daysBetween('2026-03-01', TO_DAY), 43);
            yield* seedRateRange(uah.id, pln.id, daysBetween('2026-02-05', TO_DAY), 0.1);
            yield* seedRateRange(usd.id, eur.id, daysBetween('2026-01-15', TO_DAY), 0.9);
            yield* seedRateRange(gbp.id, eur.id, daysBetween('2026-02-10', TO_DAY), 1.15);
            yield* seedRateRange(uah.id, eur.id, daysBetween('2026-01-15', TO_DAY), 0.025);
            yield* seedRateRange(chf.id, eur.id, daysBetween('2026-01-15', TO_DAY), 1.05);
            yield* seedRateRange(chf.id, uah.id, daysBetween('2026-02-20', TO_DAY), 45);
            yield* Effect.flatMap(ExchangeRateRepository, rates =>
                rates.bulkUpsert([{ baseInstrumentId: cad.id, quoteInstrumentId: uah.id, rate: 30, source: 'test' }])
            );
            yield* seedPrices(usdc.id, uah.id, daysBetween('2026-02-15', '2026-02-18'), 40);
            yield* seedRateRange(usdt.id, uah.id, daysBetween('2026-02-05', TO_DAY), 40);
            yield* seedRateRange(btc.id, usdt.id, ['2026-01-30'], 80_000);
            yield* seedRateRange(btc.id, usdt.id, ['2026-02-10'], 82_000);
            yield* seedRateRange(btc.id, usdt.id, ['2026-02-15'], 84_000);
            yield* seedPrices(btc.id, uah.id, daysBetween('2026-03-01', '2026-03-10'), 3_500_000);
            yield* seedPrices(fund.id, uah.id, ['2026-02-15'], 11);
            yield* seedPrices(fund.id, uah.id, [POST_TODAY], 12);
            yield* seedPrices(stock.id, usd.id, daysBetween('2026-02-10', '2026-02-15'), 100);
            yield* seedPrices(stock.id, usd.id, [POST_TODAY], 999);

            const allInstruments = [uah, eur, pln, usd, gbp, chf, cad, usdc, btc, fund, stock];
            const dailyValuationService = yield* DailyValuationService;
            const preloadedLoader = yield* dailyValuationService.makeSeriesLoader(uah.id, FROM_DAY, TO_DAY, allInstruments);
            const lazyLoader = yield* dailyValuationService.makeSeriesLoader(uah.id, FROM_DAY, TO_DAY);
            const days = dailyValuationService.buildDayRange(FROM_DAY, TO_DAY);
            const startEpochDay = dayToEpochDay(FROM_DAY);

            for (const instrument of allInstruments) {
                const preloadedSeries = yield* preloadedLoader.load(instrument);
                const lazySeries = yield* lazyLoader.load(instrument);

                expect(preloadedSeries.sync).toBeDefined();
                expect(lazySeries.sync).toBeUndefined();
                expect(preloadedSeries.days).toStrictEqual(lazySeries.days);

                const preloadedPoints = yield* dailyValuationService.resolveDays(preloadedSeries, days);
                const lazyPoints = yield* dailyValuationService.resolveDays(lazySeries, days);

                expect(preloadedPoints).toStrictEqual(lazyPoints);

                const sync = yield* Effect.fromNullishOr(preloadedSeries.sync);
                const scalarQuoteToBase = yield* Effect.forEach(days, day => lazySeries.quoteToBase(day));
                const scalarBridgePrice = yield* Effect.forEach(days, day => lazySeries.bridgePrice(day));
                const scalarFallbackPrice = yield* Effect.forEach(days, day => lazySeries.fallbackPrice(day));
                const scalarSampleDated = yield* Effect.forEach(days, day => lazySeries.hasDatedRate(day, day));
                const scalarFallbackDated = yield* Effect.forEach(days, day => lazySeries.hasDatedRate(day, null));

                expectVectorMatchesScalar(sync.resolveQuoteToBase(days), scalarQuoteToBase);
                expectVectorMatchesScalar(sync.resolveBridgePrice(days, startEpochDay), scalarBridgePrice);
                expectVectorMatchesScalar(sync.resolveFallbackPrice(days), scalarFallbackPrice);
                expectMaskMatchesScalar(sync.resolveHasDatedRate(days, true), scalarSampleDated);
                expectMaskMatchesScalar(sync.resolveHasDatedRate(days, false), scalarFallbackDated);
            }

            const chfSeries = yield* preloadedLoader.load(chf);
            const chfPoints = yield* dailyValuationService.resolveDays(chfSeries, ['2026-02-01', '2026-02-20']);

            expect(chfPoints.map(point => point.price)).toStrictEqual([45, 45]);
            expect(yield* chfSeries.hasDatedRate('2026-02-01', null)).toBe(false);
            expect(yield* chfSeries.hasDatedRate('2026-02-20', null)).toBe(true);

            const btcSeries = yield* preloadedLoader.load(btc);
            const btcBridgeWithinCarry = yield* btcSeries.bridgePrice('2026-02-02');
            const btcBridgeAfterCarry = yield* btcSeries.bridgePrice(daysBetween('2026-01-30', '2026-02-05')[CRYPTO_PRICE_CARRY_DAYS + 1]);

            expect(btcBridgeWithinCarry).toBe(80_000 * 40);
            expect(btcBridgeAfterCarry).toBeNull();
            expect(yield* btcSeries.bridgePrice('2026-02-10')).toBe(82_000 * 40);

            const stockSeries = yield* preloadedLoader.load(stock);
            const fundSeries = yield* preloadedLoader.load(fund);

            expect(stockSeries.days.includes(POST_TODAY)).toBe(false);
            expect(fundSeries.days.includes(POST_TODAY)).toBe(true);
        }).pipe(Effect.provide(ParityLayer))
    );

    it.effect('aggregates WealthSeriesService.loadNetWorth identically to WealthSeriesService.load and handles empty accounts', () =>
        Effect.gen(function* () {
            yield* clearAllMarketRates;
            yield* setToday(TO_DAY);

            const uah = yield* requireInstrumentByCode(CurrencyEnum.UAH);
            const eur = yield* requireInstrumentByCode(CurrencyEnum.EUR);
            const usd = yield* requireInstrumentByCode(CurrencyEnum.USD);
            const btc = yield* requireInstrumentByCode('BTC');
            const usdt = yield* requireInstrumentByCode('USDT');
            const wealthSeriesService = yield* WealthSeriesService;

            expect(yield* wealthSeriesService.loadNetWorth(uah.id, null)).toStrictEqual([]);
            expect(yield* wealthSeriesService.load(uah.id, null)).toStrictEqual([]);

            yield* seedRateRange(usd.id, eur.id, daysBetween('2026-01-01', TO_DAY), 0.9);
            yield* seedRateRange(uah.id, eur.id, daysBetween('2026-01-01', TO_DAY), 0.025);
            yield* seedRateRange(usdt.id, uah.id, daysBetween('2026-01-15', TO_DAY), 40);
            yield* seedRateRange(btc.id, usdt.id, ['2026-01-10', '2026-01-20', '2026-02-01', '2026-03-01'], 80_000);

            const stock = yield* seedStock('AGG', CurrencyEnum.USD);
            const uahAccount = yield* testSeedService.account({ instrumentId: uah.id, type: AccountTypeEnum.BANK });
            const usdAccount = yield* testSeedService.account({ instrumentId: usd.id, type: AccountTypeEnum.BANK });
            const btcAccount = yield* testSeedService.account({ instrumentId: btc.id, type: AccountTypeEnum.CRYPTO });
            const stockAccount = yield* testSeedService.account({ instrumentId: stock.id, type: AccountTypeEnum.STOCKS });
            const debtAccount = yield* testSeedService.account({
                instrumentId: uah.id,
                type: AccountTypeEnum.DEBT,
                debtType: AccountDebtTypeEnum.BORROW,
                targetBalance: convertToMicroUnits(5000),
                createdAt: at('2026-01-12')
            });

            yield* seedPrices(stock.id, usd.id, daysBetween('2026-01-01', TO_DAY), 25);
            yield* seedSplit(stock.id, '2026-02-02', 4);
            yield* seedUnits({ accountId: uahAccount.id, units: 10_000, day: '2026-01-05', baseInstrumentId: uah.id, baseAmount: 10_000 });
            yield* seedUnits({ accountId: usdAccount.id, units: 500, day: '2026-01-08', baseInstrumentId: uah.id, baseAmount: 18_000 });
            yield* seedUnits({ accountId: btcAccount.id, units: 0.25, day: '2026-01-10', baseInstrumentId: uah.id, baseAmount: 800_000 });
            yield* seedUnits({ accountId: stockAccount.id, units: 10, day: '2026-01-06', baseInstrumentId: usd.id, baseAmount: 1000 });
            yield* seedUnits({
                accountId: stockAccount.id,
                units: 30,
                day: '2026-02-02',
                baseInstrumentId: usd.id,
                baseAmount: 0,
                isAdjustment: true
            });
            yield* testDb.insert(DebtEventEntityTable).values([
                {
                    debtAccountId: debtAccount.id,
                    direction: DebtEventDirectionEnum.OPEN,
                    source: DebtEventSourceEnum.MANUAL,
                    amount: convertToMicroUnits(5000),
                    operatedAt: at('2026-01-12')
                },
                {
                    debtAccountId: debtAccount.id,
                    direction: DebtEventDirectionEnum.CLOSE,
                    source: DebtEventSourceEnum.MANUAL,
                    amount: convertToMicroUnits(1500),
                    operatedAt: at('2026-02-15')
                }
            ]);
            yield* Effect.flatMap(AccountBalanceRepository, balances =>
                balances.upsert({ accountId: debtAccount.id, amount: convertToMicroUnits(-3500) })
            );

            const netWorth = yield* wealthSeriesService.loadNetWorth(uah.id, null);
            const accountSeriesList = yield* wealthSeriesService.load(uah.id, null);

            expect(accountSeriesList).toHaveLength(5);
            expect(netWorth.length).toBeGreaterThan(0);
            expect(netWorth.some(point => point.liabilities < 0)).toBe(true);
            expect(netWorth.some(point => point.assets > 0)).toBe(true);
            expect(netWorth.some(point => point.isEstimated)).toBe(true);

            for (let index = 0; index < netWorth.length; index += 1) {
                const netWorthPoint = netWorth[index];
                let expectedValue = 0;
                let expectedAssets = 0;
                let expectedLiabilities = 0;
                let expectedEstimated = false;

                for (const series of accountSeriesList) {
                    const accountPoint = series.points[index];

                    expectedValue += accountPoint.value;
                    expectedAssets += Math.max(accountPoint.value, 0);
                    expectedLiabilities += Math.min(accountPoint.value, 0);

                    if (accountPoint.isEstimated) {
                        expectedEstimated = true;
                    }
                }

                expect(netWorthPoint.day).toBe(accountSeriesList[0].points[index].day);
                expect(netWorthPoint.value).toBeCloseTo(expectedValue, 10);
                expect(netWorthPoint.assets).toBeCloseTo(expectedAssets, 10);
                expect(netWorthPoint.liabilities).toBeCloseTo(expectedLiabilities, 10);
                expect(netWorthPoint.isEstimated).toBe(expectedEstimated);
            }
        }).pipe(Effect.provide(ParityLayer))
    );

    it.effect('buckets getDailyLedgerChanges into exact integer UTC epochDay across midnight and pre-1970 boundaries', () =>
        Effect.gen(function* () {
            const uah = yield* requireInstrumentByCode(CurrencyEnum.UAH);
            const account = yield* testSeedService.account({ instrumentId: uah.id, type: AccountTypeEnum.BANK });
            const seedAt = (isoTimestamp: string, units: number, type: TransactionTypeEnum.INCOME | TransactionTypeEnum.EXPENSE) =>
                testSeedService.manualExpense({
                    accountId: account.id,
                    amount: convertToMicroUnits(units),
                    operatedAt: new Date(isoTimestamp),
                    type
                });

            yield* seedAt('1969-12-30T23:59:59.000Z', 100, TransactionTypeEnum.INCOME);
            yield* seedAt('1969-12-31T00:00:00.000Z', 200, TransactionTypeEnum.INCOME);
            yield* seedAt('1969-12-31T23:59:59.000Z', 300, TransactionTypeEnum.INCOME);
            yield* seedAt('2026-01-10T23:59:59.000Z', 400, TransactionTypeEnum.INCOME);
            yield* seedAt('2026-01-11T00:00:00.000Z', 150, TransactionTypeEnum.EXPENSE);

            const changes = yield* Effect.flatMap(AccountBalanceRepository, repository => repository.getDailyLedgerChanges([account.id]));

            expect(changes).toStrictEqual([
                { accountId: account.id, epochDay: dayToEpochDay('1969-12-30'), amount: convertToMicroUnits(100) },
                { accountId: account.id, epochDay: -1, amount: convertToMicroUnits(500) },
                { accountId: account.id, epochDay: dayToEpochDay('2026-01-10'), amount: convertToMicroUnits(400) },
                { accountId: account.id, epochDay: dayToEpochDay('2026-01-11'), amount: convertToMicroUnits(-150) }
            ]);
        }).pipe(Effect.provide(ParityLayer))
    );
});
