import {
    AccountBalanceRepository,
    AccountDebtTypeEnum,
    AccountTypeEnum,
    convertToMicroUnits,
    DebtEventDirectionEnum,
    DebtEventEntityTable,
    DebtEventSourceEnum,
    SyncModeEnum
} from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { ExchangeRateRepository } from '../src/exchange-rate/repository/exchange-rate.repository';
import { HistoricalExchangeRateRepository } from '../src/historical-exchange-rate/repository/historical-exchange-rate.repository';
import { WealthSeriesService } from '../src/wealth/service/wealth-series.service';

import { requireInstrumentByCode, TestLayer, testDb, testSeedService } from './test-context';
import { at, daysBetween, pointOn, seedPrices, seedSplit, seedStock, seedUnits, setToday, WealthLayer } from './wealth-test-kit';

const SeriesLayer = WealthLayer.pipe(Layer.provideMerge(TestLayer));

const TODAY = '2026-03-31';
const SPLIT_DAY = '2026-02-02';

const seedSplitHolding = Effect.fnUntraced(function* (adjustmentDay: string) {
    const dollar = yield* requireInstrumentByCode('USD');
    const stock = yield* seedStock('SPLT', 'USD');
    const account = yield* testSeedService.account({ instrumentId: stock.id, type: AccountTypeEnum.STOCKS });

    yield* setToday(TODAY);
    yield* seedPrices(stock.id, dollar.id, daysBetween('2026-01-01', TODAY), 25);
    yield* seedSplit(stock.id, SPLIT_DAY, 4);
    yield* seedUnits({ accountId: account.id, units: 10, day: '2026-01-05', baseInstrumentId: dollar.id, baseAmount: 1000 });
    const adjustment = yield* seedUnits({
        accountId: account.id,
        units: 30,
        day: adjustmentDay,
        baseInstrumentId: dollar.id,
        baseAmount: 0,
        isAdjustment: true
    });
    const [series] = yield* Effect.flatMap(WealthSeriesService, service => service.load(dollar.id, '2026-01-01'));

    return { series: yield* Effect.fromNullishOr(series), adjustment };
});

describe('wealth valuation series', () => {
    it.effect('shows no jump in value across a 4:1 split recorded by the split adjustment', () =>
        Effect.gen(function* () {
            const { series, adjustment } = yield* seedSplitHolding(SPLIT_DAY);
            const held = series.points.filter(point => point.day >= '2026-01-05');

            expect(series.splitAdjustments).toStrictEqual([{ entryId: adjustment.id, day: SPLIT_DAY, splitDay: SPLIT_DAY, ratio: 4 }]);
            expect(new Set(held.map(point => point.value))).toStrictEqual(new Set([1000]));
            expect(held.some(point => point.isEstimated)).toBe(false);
            expect((yield* pointOn(series.points, '2026-02-01')).units).toBe(10);
            expect((yield* pointOn(series.points, SPLIT_DAY)).units).toBe(40);
        }).pipe(Effect.provide(SeriesLayer))
    );

    it.effect('shows no jump and no phantom return when the user corrects a split by hand days later', () =>
        Effect.gen(function* () {
            const { series, adjustment } = yield* seedSplitHolding('2026-02-09');
            const held = series.points.filter(point => point.day >= '2026-01-05');
            const chainedReturn = held.slice(1).reduce((growth, point, index) => growth * (point.value / (held[index]?.value ?? 1)), 1);

            expect(series.splitAdjustments).toStrictEqual([{ entryId: adjustment.id, day: '2026-02-09', splitDay: SPLIT_DAY, ratio: 4 }]);
            expect((yield* pointOn(series.points, '2026-02-05')).units).toBe(10);
            expect((yield* pointOn(series.points, '2026-02-05')).value).toBe(1000);
            expect(chainedReturn).toBe(1);
        }).pipe(Effect.provide(SeriesLayer))
    );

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
            yield* Effect.flatMap(HistoricalExchangeRateRepository, rates =>
                rates.bulkUpsert(
                    daysBetween('2026-03-01', TODAY).map(rateDate => ({
                        sourceInstrumentId: dollar.id,
                        targetInstrumentId: euro.id,
                        rateDate,
                        rate: 0.8
                    }))
                )
            );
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
            const dollar = yield* requireInstrumentByCode('USD');
            const account = yield* testSeedService.account({
                instrumentId: dollar.id,
                type: AccountTypeEnum.DEBT,
                debtType: AccountDebtTypeEnum.LENT,
                targetBalance: convertToMicroUnits(1000)
            });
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
            const dollar = yield* requireInstrumentByCode('USD');
            const stock = yield* seedStock('GAP', 'USD');
            const account = yield* testSeedService.account({ instrumentId: stock.id, type: AccountTypeEnum.STOCKS });

            yield* setToday(TODAY);
            yield* seedPrices(stock.id, dollar.id, daysBetween('2026-03-01', '2026-03-10'), 20);
            yield* seedPrices(stock.id, dollar.id, daysBetween('2026-03-20', TODAY), 30);
            yield* seedUnits({ accountId: account.id, units: 10, day: '2026-03-01', baseInstrumentId: dollar.id, baseAmount: 200 });
            const [series] = yield* Effect.flatMap(WealthSeriesService, service => service.load(dollar.id, '2026-03-01'));
            const { points } = yield* Effect.fromNullishOr(series);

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
});
