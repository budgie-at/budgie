import {
    AccountBalanceRepository,
    AccountDebtTypeEnum,
    AccountTypeEnum,
    convertToMicroUnits,
    DebtEventDirectionEnum,
    DebtEventEntityTable,
    DebtEventSourceEnum,
    HistoricalExchangeRateEntityTable,
    InstrumentPriceProviderEnum,
    InstrumentRepository,
    InstrumentTypeEnum,
    SyncModeEnum
} from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import { eq, or } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { ExchangeRateRepository } from '../src/exchange-rate/repository/exchange-rate.repository';
import { HistoricalExchangeRateRepository } from '../src/historical-exchange-rate/repository/historical-exchange-rate.repository';
import { WealthSeriesService } from '../src/wealth/service/wealth-series.service';

import { requireInstrumentByCode, TestLayer, testDb, testSeedService } from './test-context';
import { at, daysBetween, pointOn, seedPrices, seedStock, seedUnits, setToday, WealthLayer } from './wealth-test-kit';

const SeriesLayer = WealthLayer.pipe(Layer.provideMerge(TestLayer));

const TODAY = '2026-03-31';

const loadOnlySeries = (baseInstrumentId: number, fromDay: string) =>
    Effect.flatMap(
        Effect.flatMap(WealthSeriesService, service => service.load(baseInstrumentId, fromDay)),
        ([series]) => Effect.fromNullishOr(series)
    );

const seedHistoricalRates = (sourceInstrumentId: number, targetInstrumentId: number, days: readonly string[], rate: number) =>
    Effect.flatMap(HistoricalExchangeRateRepository, rates =>
        rates.bulkUpsert(days.map(rateDate => ({ sourceInstrumentId, targetInstrumentId, rateDate, rate })))
    );

const seedLentDebt = Effect.fnUntraced(function* (createdAt: Date) {
    const dollar = yield* requireInstrumentByCode('USD');
    const account = yield* testSeedService.account({
        instrumentId: dollar.id,
        type: AccountTypeEnum.DEBT,
        debtType: AccountDebtTypeEnum.LENT,
        targetBalance: convertToMicroUnits(1000),
        createdAt
    });

    return { dollar, account };
});

const seedPartlyClosedLegacyDebt = Effect.gen(function* () {
    const { dollar, account } = yield* seedLentDebt(at('2026-01-10'));

    yield* setToday(TODAY);
    yield* testDb.insert(DebtEventEntityTable).values({
        debtAccountId: account.id,
        direction: DebtEventDirectionEnum.CLOSE,
        source: DebtEventSourceEnum.MANUAL,
        amount: convertToMicroUnits(300),
        operatedAt: at('2026-02-10')
    });
    yield* Effect.flatMap(AccountBalanceRepository, balances =>
        balances.upsert({ accountId: account.id, amount: convertToMicroUnits(700) })
    );

    return dollar;
});

const seedGapStock = Effect.fnUntraced(function* (firstDay: string, lastPricedDay: string) {
    const dollar = yield* requireInstrumentByCode('USD');
    const stock = yield* seedStock('GAP', 'USD');
    const account = yield* testSeedService.account({ instrumentId: stock.id, type: AccountTypeEnum.STOCKS });

    yield* setToday(TODAY);
    yield* seedPrices(stock.id, dollar.id, daysBetween(firstDay, lastPricedDay), 20);
    yield* seedUnits({ accountId: account.id, units: 10, day: firstDay, baseInstrumentId: dollar.id, baseAmount: 200 });

    return { dollar, stock };
});

const seedTestFund = Effect.fnUntraced(function* () {
    const hryvnia = yield* requireInstrumentByCode('UAH');
    const fund = yield* Effect.flatMap(InstrumentRepository, instruments =>
        instruments.create({
            code: 'INZHUR:TEST',
            name: 'Test fund',
            symbol: 'TF',
            type: InstrumentTypeEnum.FUND,
            priceProvider: InstrumentPriceProviderEnum.INZHUR,
            providerInstrumentId: 'TEST'
        })
    );
    const account = yield* testSeedService.account({ instrumentId: fund.id, type: AccountTypeEnum.SAVINGS });

    yield* setToday(TODAY);

    return { hryvnia, fund, account };
});

const seedKlinesBridgedCoin = Effect.fnUntraced(function* (lastKlineDay: string, firstSampleDay: string, firstTetherRateDay: string) {
    const dollar = yield* requireInstrumentByCode('USD');
    const tether = yield* requireInstrumentByCode('USDT');
    const coin = yield* Effect.flatMap(InstrumentRepository, instruments =>
        instruments.create({
            code: 'OLDCOIN',
            name: 'Old coin',
            symbol: 'OLDC',
            type: InstrumentTypeEnum.CRYPTO,
            priceProvider: InstrumentPriceProviderEnum.COINGECKO,
            providerInstrumentId: 'old-coin'
        })
    );
    const account = yield* testSeedService.account({ instrumentId: coin.id, type: AccountTypeEnum.CRYPTO });

    yield* setToday(TODAY);
    yield* seedPrices(coin.id, dollar.id, daysBetween(firstSampleDay, TODAY), 60);
    yield* testDb
        .delete(HistoricalExchangeRateEntityTable)
        .where(
            or(
                eq(HistoricalExchangeRateEntityTable.sourceInstrumentId, tether.id),
                eq(HistoricalExchangeRateEntityTable.targetInstrumentId, tether.id)
            )
        );
    yield* seedHistoricalRates(coin.id, tether.id, daysBetween('2026-03-01', lastKlineDay), 50);
    yield* seedHistoricalRates(tether.id, dollar.id, daysBetween(firstTetherRateDay, TODAY), 1);
    yield* seedUnits({ accountId: account.id, units: 2, day: '2026-03-01', baseInstrumentId: dollar.id, baseAmount: 100 });

    return (fromDay: string) => Effect.map(loadOnlySeries(dollar.id, fromDay), series => series.points);
});

describe('wealth valuation sources', () => {
    it.effect('ends a CRYPTO_SYNC account at the stored balance valued like the header and does not carry the residual back', () =>
        Effect.gen(function* () {
            const euro = yield* requireInstrumentByCode('EUR');
            const dollar = yield* requireInstrumentByCode('USD');
            const account = yield* testSeedService.account({ instrumentId: dollar.id, type: AccountTypeEnum.CRYPTO_SYNC });
            const balances = yield* AccountBalanceRepository;

            yield* setToday(TODAY);
            yield* seedUnits({ accountId: account.id, units: 200, day: '2026-03-10', baseInstrumentId: euro.id, baseAmount: 160 });
            yield* balances.upsert({ accountId: account.id, amount: convertToMicroUnits(500) });
            yield* Effect.flatMap(ExchangeRateRepository, rates =>
                rates.bulkUpsert([{ baseInstrumentId: dollar.id, quoteInstrumentId: euro.id, rate: 0.9, source: 'test' }])
            );
            yield* seedHistoricalRates(dollar.id, euro.id, daysBetween('2026-03-01', TODAY), 0.8);
            const [series] = yield* Effect.flatMap(WealthSeriesService, service => service.load(euro.id, '2026-03-01'));
            const [netWorth] = yield* balances.getNetWorth(euro.id);
            const { points } = yield* Effect.fromNullishOr(series);

            expect(points.at(-1)).toStrictEqual({ day: TODAY, units: 500, value: 450, isEstimated: false });
            expect(points.at(-1)?.value).toBe(netWorth.netWorth / convertToMicroUnits(1));
            expect((yield* pointOn(points, '2026-03-09')).units).toBe(0);
            expect(yield* pointOn(points, '2026-03-10')).toStrictEqual({ day: '2026-03-10', units: 500, value: 400, isEstimated: false });
        }).pipe(Effect.provide(SeriesLayer))
    );

    it.effect('rebuilds a BACKWARD-synced account from its setup balance', () =>
        Effect.gen(function* () {
            const dollar = yield* requireInstrumentByCode('USD');
            const account = yield* testSeedService.account({ instrumentId: dollar.id, type: AccountTypeEnum.BANK_SYNC });

            yield* setToday(TODAY);
            yield* testSeedService.sync({ accountId: account.id, mode: SyncModeEnum.BACKWARD, setupBalance: convertToMicroUnits(1000) });
            yield* seedUnits({ accountId: account.id, units: -100, day: '2026-03-05', baseInstrumentId: dollar.id, baseAmount: 100 });
            yield* seedUnits({ accountId: account.id, units: 50, day: '2026-03-20', baseInstrumentId: dollar.id, baseAmount: 50 });
            const [series] = yield* Effect.flatMap(WealthSeriesService, service => service.load(dollar.id, '2026-03-01'));
            const { points } = yield* Effect.fromNullishOr(series);

            expect((yield* pointOn(points, '2026-03-04')).units).toBe(0);
            expect((yield* pointOn(points, '2026-03-05')).units).toBe(950);
            expect((yield* pointOn(points, '2026-03-19')).value).toBe(950);
            expect(points.at(-1)).toStrictEqual({ day: TODAY, units: 1000, value: 1000, isEstimated: false });
        }).pipe(Effect.provide(SeriesLayer))
    );

    it.effect('values a debt account from its debt events on the day before a repayment', () =>
        Effect.gen(function* () {
            const { dollar, account } = yield* seedLentDebt(at('2026-01-10'));
            const debtEvent = (direction: DebtEventDirectionEnum, amount: number, day: string) => ({
                debtAccountId: account.id,
                direction,
                source: DebtEventSourceEnum.MANUAL,
                amount: convertToMicroUnits(amount),
                operatedAt: at(day)
            });

            yield* setToday(TODAY);
            yield* testDb
                .insert(DebtEventEntityTable)
                .values([
                    debtEvent(DebtEventDirectionEnum.OPEN, 1000, '2026-01-10'),
                    debtEvent(DebtEventDirectionEnum.CLOSE, 300, '2026-02-10'),
                    debtEvent(DebtEventDirectionEnum.CLOSE, 200, '2026-03-10')
                ]);
            yield* Effect.flatMap(AccountBalanceRepository, balances =>
                balances.upsert({ accountId: account.id, amount: convertToMicroUnits(500) })
            );
            const [series] = yield* Effect.flatMap(WealthSeriesService, service => service.load(dollar.id, '2026-01-01'));
            const { points } = yield* Effect.fromNullishOr(series);

            expect((yield* pointOn(points, '2026-01-09')).units).toBe(0);
            expect((yield* pointOn(points, '2026-02-09')).units).toBe(1000);
            expect((yield* pointOn(points, '2026-03-09')).units).toBe(700);
            expect((yield* pointOn(points, '2026-03-10')).units).toBe(500);
            expect(points.at(-1)?.value).toBe(500);
        }).pipe(Effect.provide(SeriesLayer))
    );

    it.effect('carries a missing price for three days and then flags the day as estimated', () =>
        Effect.gen(function* () {
            const { dollar, stock } = yield* seedGapStock('2026-03-01', '2026-03-10');

            yield* seedPrices(stock.id, dollar.id, daysBetween('2026-03-20', TODAY), 30);
            const { points } = yield* loadOnlySeries(dollar.id, '2026-03-01');

            expect(yield* pointOn(points, '2026-03-13')).toStrictEqual({ day: '2026-03-13', units: 10, value: 200, isEstimated: false });
            expect(daysBetween('2026-03-14', '2026-03-19').map(day => points.find(point => point.day === day)?.isEstimated)).toStrictEqual([
                true,
                true,
                true,
                true,
                true,
                true
            ]);
            expect((yield* pointOn(points, '2026-03-20')).isEstimated).toBe(false);
        }).pipe(Effect.provide(SeriesLayer))
    );

    it.effect('starts a legacy debt without an OPEN event at its target balance from the account start', () =>
        Effect.gen(function* () {
            const dollar = yield* seedPartlyClosedLegacyDebt;
            const { points } = yield* loadOnlySeries(dollar.id, '2026-01-01');

            expect((yield* pointOn(points, '2026-01-09')).units).toBe(0);
            expect((yield* pointOn(points, '2026-01-10')).units).toBe(1000);
            expect((yield* pointOn(points, '2026-02-09')).units).toBe(1000);
            expect((yield* pointOn(points, '2026-02-10')).units).toBe(700);
        }).pipe(Effect.provide(SeriesLayer))
    );

    it.effect('starts the all-time net worth at a legacy debt opening that has no OPEN event', () =>
        Effect.gen(function* () {
            const dollar = yield* seedPartlyClosedLegacyDebt;
            const netWorth = yield* Effect.flatMap(WealthSeriesService, service => service.loadNetWorth(dollar.id, null));

            expect(netWorth.at(0)).toMatchObject({ day: '2026-01-10', value: 1000 });
            expect(netWorth.find(point => point.day === '2026-02-09')?.value).toBe(1000);
            expect(netWorth.find(point => point.day === '2026-02-10')?.value).toBe(700);
        }).pipe(Effect.provide(SeriesLayer))
    );

    it.effect('flags today as estimated when held units have no rate to the base', () =>
        Effect.gen(function* () {
            const dollar = yield* requireInstrumentByCode('USD');
            const stock = yield* seedStock('NORATE', 'USD');
            const account = yield* testSeedService.account({ instrumentId: stock.id, type: AccountTypeEnum.STOCKS });

            yield* setToday(TODAY);
            yield* seedUnits({ accountId: account.id, units: 10, day: '2026-03-01', baseInstrumentId: dollar.id, baseAmount: 100 });
            const { points } = yield* loadOnlySeries(dollar.id, '2026-03-01');

            expect(points.at(-1)).toStrictEqual({ day: TODAY, units: 10, value: 0, isEstimated: true });
        }).pipe(Effect.provide(SeriesLayer))
    );

    it.effect(
        'values fund days without a sample from the nearest earlier sample, else the earliest one, never the live rate, as estimates',
        () =>
            Effect.gen(function* () {
                const { hryvnia, fund, account } = yield* seedTestFund();

                yield* seedPrices(fund.id, hryvnia.id, ['2026-03-01'], 11);
                yield* seedPrices(fund.id, hryvnia.id, ['2026-03-20'], 12);
                yield* Effect.flatMap(ExchangeRateRepository, rates =>
                    rates.bulkUpsert([{ baseInstrumentId: fund.id, quoteInstrumentId: hryvnia.id, rate: 20, source: 'test' }])
                );
                yield* seedUnits({ accountId: account.id, units: 10, day: '2026-01-05', baseInstrumentId: hryvnia.id, baseAmount: 100 });
                const { points } = yield* loadOnlySeries(hryvnia.id, '2026-01-01');

                expect(yield* pointOn(points, '2026-01-05')).toStrictEqual({ day: '2026-01-05', units: 10, value: 110, isEstimated: true });
                expect(yield* pointOn(points, '2026-03-19')).toStrictEqual({ day: '2026-03-19', units: 10, value: 110, isEstimated: true });
                expect(yield* pointOn(points, '2026-03-20')).toStrictEqual({
                    day: '2026-03-20',
                    units: 10,
                    value: 120,
                    isEstimated: false
                });
            }).pipe(Effect.provide(SeriesLayer))
    );

    it.effect('carries the last stock price forward as an estimate across a long gap and when only an earlier sample exists', () =>
        Effect.gen(function* () {
            const { dollar } = yield* seedGapStock('2026-01-05', '2026-01-10');
            const { points } = yield* loadOnlySeries(dollar.id, '2026-01-01');
            const { points: lateWindow } = yield* loadOnlySeries(dollar.id, '2026-03-01');

            expect(yield* pointOn(points, '2026-01-10')).toStrictEqual({ day: '2026-01-10', units: 10, value: 200, isEstimated: false });
            expect(yield* pointOn(points, '2026-02-20')).toStrictEqual({ day: '2026-02-20', units: 10, value: 200, isEstimated: true });
            expect(yield* pointOn(points, '2026-03-30')).toStrictEqual({ day: '2026-03-30', units: 10, value: 200, isEstimated: true });
            expect(yield* pointOn(lateWindow, '2026-03-10')).toStrictEqual({ day: '2026-03-10', units: 10, value: 200, isEstimated: true });
        }).pipe(Effect.provide(SeriesLayer))
    );

    it.effect('carries the last raw sample before a later window start at each day rate instead of the next sample', () =>
        Effect.gen(function* () {
            const euro = yield* requireInstrumentByCode('EUR');
            const { dollar, stock } = yield* seedGapStock('2025-12-01', '2025-12-01');

            yield* seedPrices(stock.id, dollar.id, ['2026-03-25'], 40);
            yield* seedHistoricalRates(dollar.id, euro.id, daysBetween('2025-12-01', '2026-01-14'), 0.9);
            yield* seedHistoricalRates(dollar.id, euro.id, daysBetween('2026-01-15', '2026-01-19'), 0.8);
            yield* seedHistoricalRates(dollar.id, euro.id, daysBetween('2026-01-20', TODAY), 0.85);
            const { points } = yield* loadOnlySeries(euro.id, '2026-01-15');
            const { points: fullWindow } = yield* loadOnlySeries(euro.id, '2025-12-01');

            expect(yield* pointOn(points, '2026-01-20')).toStrictEqual({ day: '2026-01-20', units: 10, value: 170, isEstimated: true });
            expect(yield* pointOn(fullWindow, '2026-01-20')).toStrictEqual(yield* pointOn(points, '2026-01-20'));
        }).pipe(Effect.provide(SeriesLayer))
    );

    it.effect('values a stablecoin held for over a year at each day dollar rate before its first CoinGecko sample', () =>
        Effect.gen(function* () {
            const euro = yield* requireInstrumentByCode('EUR');
            const dollar = yield* requireInstrumentByCode('USD');
            const tether = yield* requireInstrumentByCode('USDT');
            const account = yield* testSeedService.account({ instrumentId: tether.id, type: AccountTypeEnum.CRYPTO });

            yield* setToday(TODAY);
            yield* seedPrices(tether.id, tether.quoteInstrumentId ?? euro.id, daysBetween('2025-04-01', TODAY), 0.95);
            yield* seedHistoricalRates(dollar.id, euro.id, daysBetween('2025-01-01', '2025-03-31'), 0.9);
            yield* seedHistoricalRates(dollar.id, euro.id, daysBetween('2025-04-01', TODAY), 0.8);
            yield* seedUnits({ accountId: account.id, units: 100, day: '2025-01-05', baseInstrumentId: euro.id, baseAmount: 90 });
            const { points } = yield* loadOnlySeries(euro.id, '2025-01-01');

            expect(yield* pointOn(points, '2025-02-01')).toStrictEqual({ day: '2025-02-01', units: 100, value: 90, isEstimated: true });
        }).pipe(Effect.provide(SeriesLayer))
    );

    it.effect('flags fiat days valued at the earliest direct rate as estimated, even when a bridged rate is already dated', () =>
        Effect.gen(function* () {
            const euro = yield* requireInstrumentByCode('EUR');
            const dollar = yield* requireInstrumentByCode('USD');
            const pound = yield* requireInstrumentByCode('GBP');
            const account = yield* testSeedService.account({ instrumentId: pound.id });

            yield* setToday(TODAY);
            yield* testDb
                .delete(HistoricalExchangeRateEntityTable)
                .where(
                    or(
                        eq(HistoricalExchangeRateEntityTable.sourceInstrumentId, pound.id),
                        eq(HistoricalExchangeRateEntityTable.targetInstrumentId, pound.id)
                    )
                );
            yield* seedHistoricalRates(pound.id, euro.id, daysBetween('2026-01-15', TODAY), 1.2);
            yield* seedHistoricalRates(dollar.id, euro.id, daysBetween('2026-01-01', TODAY), 0.9);
            yield* seedHistoricalRates(pound.id, dollar.id, daysBetween('2026-02-01', TODAY), 1.3);
            yield* seedUnits({ accountId: account.id, units: 100, day: '2026-01-05', baseInstrumentId: dollar.id, baseAmount: 130 });
            const { points } = yield* loadOnlySeries(dollar.id, '2026-01-01');

            expect(yield* pointOn(points, '2026-01-10')).toStrictEqual({ day: '2026-01-10', units: 100, value: 130, isEstimated: true });
            expect(yield* pointOn(points, '2026-01-20')).toStrictEqual({ day: '2026-01-20', units: 100, value: 130, isEstimated: true });
            expect(yield* pointOn(points, '2026-02-10')).toStrictEqual({ day: '2026-02-10', units: 100, value: 130, isEstimated: false });
        }).pipe(Effect.provide(SeriesLayer))
    );

    it.effect('flags stock days whose quote currency is valued at the earliest later rate as estimated', () =>
        Effect.gen(function* () {
            const euro = yield* requireInstrumentByCode('EUR');
            const { dollar } = yield* seedGapStock('2026-01-05', TODAY);

            yield* testDb
                .delete(HistoricalExchangeRateEntityTable)
                .where(
                    or(
                        eq(HistoricalExchangeRateEntityTable.sourceInstrumentId, dollar.id),
                        eq(HistoricalExchangeRateEntityTable.targetInstrumentId, dollar.id)
                    )
                );
            yield* seedHistoricalRates(dollar.id, euro.id, daysBetween('2026-02-01', TODAY), 0.9);
            const { points } = yield* loadOnlySeries(euro.id, '2026-01-01');

            expect(yield* pointOn(points, '2026-01-10')).toStrictEqual({ day: '2026-01-10', units: 10, value: 180, isEstimated: true });
            expect(yield* pointOn(points, '2026-02-10')).toStrictEqual({ day: '2026-02-10', units: 10, value: 180, isEstimated: false });
        }).pipe(Effect.provide(SeriesLayer))
    );

    it.effect('sums fractional units in micro-units so a fully sold unpriced holding is exactly empty', () =>
        Effect.gen(function* () {
            const dollar = yield* requireInstrumentByCode('USD');
            const stock = yield* seedStock('DUST', 'USD');
            const account = yield* testSeedService.account({ instrumentId: stock.id, type: AccountTypeEnum.STOCKS });

            yield* setToday(TODAY);
            yield* seedUnits({ accountId: account.id, units: 0.1, day: '2026-03-01', baseInstrumentId: dollar.id, baseAmount: 1 });
            yield* seedUnits({ accountId: account.id, units: 0.2, day: '2026-03-02', baseInstrumentId: dollar.id, baseAmount: 2 });
            yield* seedUnits({ accountId: account.id, units: -0.3, day: '2026-03-03', baseInstrumentId: dollar.id, baseAmount: 3 });
            yield* seedUnits({ accountId: account.id, units: 1, day: '2026-03-10', baseInstrumentId: dollar.id, baseAmount: 10 });
            const { points } = yield* loadOnlySeries(dollar.id, '2026-03-01');

            expect(yield* pointOn(points, '2026-03-05')).toStrictEqual({ day: '2026-03-05', units: 0, value: 0, isEstimated: false });
            expect((yield* pointOn(points, '2026-03-01')).units).toBe(0.1);
            expect((yield* pointOn(points, '2026-03-02')).units).toBe(0.3);
            expect((yield* pointOn(points, '2026-03-10')).units).toBe(1);
        }).pipe(Effect.provide(SeriesLayer))
    );

    it.effect('values old crypto days from Binance klines bridged through USDT, flagged as estimated before the first USDT rate', () =>
        Effect.gen(function* () {
            const points = yield* (yield* seedKlinesBridgedCoin('2026-03-14', '2026-03-15', '2026-03-05'))('2026-03-01');

            expect((yield* pointOn(points, '2026-03-03')).isEstimated).toBe(true);
            expect(yield* pointOn(points, '2026-03-06')).toStrictEqual({ day: '2026-03-06', units: 2, value: 100, isEstimated: false });
            expect(yield* pointOn(points, '2026-03-20')).toStrictEqual({ day: '2026-03-20', units: 2, value: 120, isEstimated: false });
        }).pipe(Effect.provide(SeriesLayer))
    );

    it.effect(
        'carries the last bridged kline price across a gap instead of the next CoinGecko sample, also from a later window start',
        () =>
            Effect.gen(function* () {
                const loadFrom = yield* seedKlinesBridgedCoin('2026-03-10', '2026-03-20', '2026-03-01');

                for (const fromDay of ['2026-03-01', '2026-03-16']) {
                    const points = yield* loadFrom(fromDay);

                    expect(yield* pointOn(points, '2026-03-16')).toStrictEqual({
                        day: '2026-03-16',
                        units: 2,
                        value: 100,
                        isEstimated: true
                    });
                    expect(yield* pointOn(points, '2026-03-20')).toStrictEqual({
                        day: '2026-03-20',
                        units: 2,
                        value: 120,
                        isEstimated: false
                    });
                }
            }).pipe(Effect.provide(SeriesLayer))
    );
});
