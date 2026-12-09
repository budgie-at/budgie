import { AccountTypeEnum, Db, HistoricalExchangeRateEntityTable } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { HistoricalExchangeRateRepository } from '../src/historical-exchange-rate/repository/historical-exchange-rate.repository';
import { WealthSeriesService } from '../src/wealth/service/wealth-series.service';

import { requireInstrumentByCode, TestLayer, testSeedService } from './test-context';
import { daysBetween, pointOn, seedPrices, seedSplit, seedStock, seedUnits, setToday, WealthLayer } from './wealth-test-kit';

import type { WealthSeriesPointInterface } from '../src/wealth/interface/wealth-series-point.interface';

const SeriesLayer = WealthLayer.pipe(Layer.provideMerge(TestLayer));

const TODAY = '2026-03-31';
const SPLIT_DAY = '2026-02-02';
const SECOND_SPLIT_DAY = '2026-03-02';

const seedSplitStock = Effect.fnUntraced(function* (symbol: string, price: number, ratio: number = 4) {
    const dollar = yield* requireInstrumentByCode('USD');
    const stock = yield* seedStock(symbol, 'USD');
    const account = yield* testSeedService.account({ instrumentId: stock.id, type: AccountTypeEnum.STOCKS });

    yield* setToday(TODAY);
    yield* seedPrices(stock.id, dollar.id, daysBetween('2026-01-01', TODAY), price);
    yield* seedSplit(stock.id, SPLIT_DAY, ratio);

    const holding = (units: number, day: string, baseAmount: number, isAdjustment = false) =>
        seedUnits({ accountId: account.id, units, day, baseInstrumentId: dollar.id, baseAmount, isAdjustment });
    const load = Effect.flatMap(
        Effect.flatMap(WealthSeriesService, service => service.load(dollar.id, '2026-01-01')),
        ([series]) => Effect.fromNullishOr(series)
    );
    const loadLateCorrected = Effect.gen(function* () {
        const adjustment = yield* holding(30, '2026-02-09', 0, true);
        const series = yield* load;

        expect(series.splitAdjustments).toStrictEqual([
            {
                entryId: adjustment.id,
                day: '2026-02-09',
                splitDay: SPLIT_DAY,
                ratio: 4,
                units: 30,
                splits: [{ eventDate: SPLIT_DAY, value: 4, units: 30, postSplitBasisEntries: [] }]
            }
        ]);

        return series;
    });

    return { stock, account, holding, load, loadLateCorrected };
});

const heldValues = (points: readonly WealthSeriesPointInterface[], fromDay = '2026-01-05') =>
    points.filter(point => point.day >= fromDay).map(point => point.value);

describe('wealth valuation series', () => {
    it.effect('starts the net worth series at the requested day, clamped between the first change and today', () =>
        Effect.gen(function* () {
            const { holding } = yield* seedSplitStock('NWFD', 25);
            const dollar = yield* requireInstrumentByCode('USD');
            const loadNetWorth = (fromDay: string | null) =>
                Effect.flatMap(WealthSeriesService, service => service.loadNetWorth(dollar.id, fromDay));

            yield* holding(10, '2026-01-05', 1000);

            const fromChange = yield* loadNetWorth(null);
            const afterChange = yield* loadNetWorth('2026-02-10');
            const beforeChange = yield* loadNetWorth('2025-06-01');
            const afterToday = yield* loadNetWorth('2099-01-01');

            expect(fromChange.at(0)?.day).toBe('2026-01-05');
            expect(afterChange.at(0)?.day).toBe('2026-02-10');
            expect(afterChange.at(-1)?.day).toBe(TODAY);
            expect(beforeChange.at(0)?.day).toBe('2026-01-05');
            expect(afterToday.map(point => point.day)).toEqual([TODAY]);
        }).pipe(Effect.provide(SeriesLayer))
    );

    it.effect('shows no jump in value across a 4:1 split recorded by the split adjustment', () =>
        Effect.gen(function* () {
            const { holding, load } = yield* seedSplitStock('SPLT', 25);

            yield* holding(10, '2026-01-05', 1000);
            const adjustment = yield* holding(30, SPLIT_DAY, 0, true);
            const series = yield* load;

            expect(series.splitAdjustments).toStrictEqual([
                {
                    entryId: adjustment.id,
                    day: SPLIT_DAY,
                    splitDay: SPLIT_DAY,
                    ratio: 4,
                    units: 30,
                    splits: [{ eventDate: SPLIT_DAY, value: 4, units: 30, postSplitBasisEntries: [] }]
                }
            ]);
            expect(new Set(heldValues(series.points))).toStrictEqual(new Set([1000]));
            expect(series.points.some(point => point.day >= '2026-01-05' && point.isEstimated)).toBe(false);
            expect((yield* pointOn(series.points, '2026-02-01')).units).toBe(10);
            expect((yield* pointOn(series.points, SPLIT_DAY)).units).toBe(40);
        }).pipe(Effect.provide(SeriesLayer))
    );

    it.effect('keeps every held day at the same value when the user corrects a split by hand days later', () =>
        Effect.gen(function* () {
            const { holding, loadLateCorrected } = yield* seedSplitStock('LATE', 25);

            yield* holding(10, '2026-01-05', 1000);
            const series = yield* loadLateCorrected;

            expect((yield* pointOn(series.points, '2026-02-05')).units).toBe(10);
            expect((yield* pointOn(series.points, '2026-02-09')).value).toBe(1000);
            expect((yield* pointOn(series.points, '2026-02-10')).value).toBe(1000);
            expect(heldValues(series.points).every(value => value === 1000)).toBe(true);
        }).pipe(Effect.provide(SeriesLayer))
    );

    it.effect('applies a delayed correction only to the units held at the split, not to trades after it', () =>
        Effect.gen(function* () {
            const { holding, load } = yield* seedSplitStock('SELL', 25);

            yield* holding(10, '2026-01-05', 1000);
            yield* holding(-5, '2026-02-04', 125);
            yield* holding(30, '2026-02-09', 0, true);
            const { points } = yield* load;
            const beforeSplit = points.filter(point => point.day >= '2026-01-05' && point.day < SPLIT_DAY);
            const afterSale = points.filter(point => point.day >= '2026-02-04');

            expect(beforeSplit.every(point => point.value === 1000)).toBe(true);
            expect(afterSale.every(point => point.value === 875)).toBe(true);
            expect((yield* pointOn(points, '2026-02-08')).value).toBe(875);
        }).pipe(Effect.provide(SeriesLayer))
    );

    it.effect('recognises one hand correction covering two splits for a backdated buy entered after both', () =>
        Effect.gen(function* () {
            const { stock, holding, load } = yield* seedSplitStock('TWICE', 2.5);

            yield* seedSplit(stock.id, SECOND_SPLIT_DAY, 10);
            yield* holding(1, '2026-01-05', 100);
            const adjustment = yield* holding(39, '2026-03-10', 0, true);
            const series = yield* load;

            expect(series.splitAdjustments).toStrictEqual([
                {
                    entryId: adjustment.id,
                    day: '2026-03-10',
                    splitDay: SECOND_SPLIT_DAY,
                    ratio: 40,
                    units: 39,
                    splits: [
                        { eventDate: SPLIT_DAY, value: 4, units: 3, postSplitBasisEntries: [] },
                        { eventDate: SECOND_SPLIT_DAY, value: 10, units: 36, postSplitBasisEntries: [] }
                    ]
                }
            ]);
            expect(heldValues(series.points).every(value => value === 100)).toBe(true);
        }).pipe(Effect.provide(SeriesLayer))
    );

    it.effect('never takes a small same-sign adjustment for the split of a fractional holding', () =>
        Effect.gen(function* () {
            const { holding, load } = yield* seedSplitStock('DUST', 25, 2);

            yield* holding(0.5, '2026-01-05', 25);
            yield* holding(0.05, '2026-02-03', 0, true);
            const series = yield* load;

            expect(series.splitAdjustments).toStrictEqual([]);
            expect((yield* pointOn(series.points, '2026-02-02')).value).toBe(12.5);
        }).pipe(Effect.provide(SeriesLayer))
    );

    it.effect('shows no crash on the day of a split an unrelated small adjustment only partly covers', () =>
        Effect.gen(function* () {
            const { holding, load } = yield* seedSplitStock('PART', 25);

            yield* holding(10, '2026-01-05', 1000);
            yield* holding(1, '2026-02-05', 0, true);
            const series = yield* load;

            expect(series.splitAdjustments).toStrictEqual([]);
            expect(new Set(heldValues(series.points, '2026-02-02').slice(0, 3))).toStrictEqual(new Set([250]));
            expect((yield* pointOn(series.points, '2026-01-30')).value).toBe(250);
        }).pipe(Effect.provide(SeriesLayer))
    );

    it.effect('scales the units held before a split once when two adjustments correct it', () =>
        Effect.gen(function* () {
            const { holding, load } = yield* seedSplitStock('PAIR', 25);

            yield* holding(10, '2026-01-05', 1000);
            yield* holding(20, '2026-02-09', 0, true);
            yield* holding(10, '2026-02-12', 0, true);
            const series = yield* load;

            expect(series.splitAdjustments.map(adjustment => adjustment.units)).toStrictEqual([20, 10]);
            expect(heldValues(series.points).every(value => value === 1000)).toBe(true);
        }).pipe(Effect.provide(SeriesLayer))
    );

    it.effect('scales the units held before two splits once each when two adjustments share the later split', () =>
        Effect.gen(function* () {
            const { stock, holding, load } = yield* seedSplitStock('SHARE', 2.5);

            yield* seedSplit(stock.id, SECOND_SPLIT_DAY, 10);
            yield* holding(1, '2026-01-05', 100);
            yield* holding(3, '2026-03-10', 0, true);
            yield* holding(36, '2026-03-11', 0, true);
            const series = yield* load;

            expect(series.splitAdjustments.map(adjustment => adjustment.ratio)).toStrictEqual([10, 40]);
            expect(heldValues(series.points).every(value => value === 100)).toBe(true);
        }).pipe(Effect.provide(SeriesLayer))
    );

    it.effect('scales a backdated buy between two grouped splits by the later split only', () =>
        Effect.gen(function* () {
            const { stock, holding, load } = yield* seedSplitStock('GROUP', 2.5);

            yield* seedSplit(stock.id, SECOND_SPLIT_DAY, 10);
            yield* holding(1, '2026-01-05', 100);
            yield* holding(2, '2026-02-10', 50);
            yield* holding(57, '2026-03-10', 0, true);
            const series = yield* load;

            expect(series.splitAdjustments.map(adjustment => adjustment.ratio)).toStrictEqual([40]);
            expect((yield* pointOn(series.points, '2026-02-09')).value).toBe(100);
            expect(heldValues(series.points, '2026-02-10').every(value => value === 150)).toBe(true);
        }).pipe(Effect.provide(SeriesLayer))
    );

    it.effect('does not treat a pre-split trade entered at the split-adjusted price as a split', () =>
        Effect.gen(function* () {
            const { holding, load } = yield* seedSplitStock('POST', 25);

            yield* holding(40, '2026-01-05', 1000);
            yield* holding(120, '2026-02-09', 3000, true);
            const series = yield* load;

            expect(series.splitAdjustments).toStrictEqual([]);
            expect((yield* pointOn(series.points, '2026-02-01')).value).toBe(1000);
        }).pipe(Effect.provide(SeriesLayer))
    );

    it.effect('scales only the pre-split basis units when a backdated buy at the adjusted price follows a recognised split', () =>
        Effect.gen(function* () {
            const { holding, load } = yield* seedSplitStock('BACK', 25);

            yield* holding(10, '2026-01-05', 1000);
            yield* holding(30, SPLIT_DAY, 0, true);
            yield* holding(8, '2026-01-20', 200);
            const series = yield* load;

            expect(
                series.splitAdjustments.flatMap(adjustment => adjustment.splits.map(split => split.postSplitBasisEntries))
            ).toStrictEqual([[{ day: '2026-01-20', units: 8 }]]);
            expect((yield* pointOn(series.points, '2026-01-10')).value).toBe(1000);
            expect((yield* pointOn(series.points, '2026-01-25')).value).toBe(1200);
            expect((yield* pointOn(series.points, SPLIT_DAY)).value).toBe(1200);
        }).pipe(Effect.provide(SeriesLayer))
    );

    it.effect('converts a trade cost recorded in another currency at that day rate when recognising a split', () =>
        Effect.gen(function* () {
            const euro = yield* requireInstrumentByCode('EUR');
            const dollar = yield* requireInstrumentByCode('USD');
            const { account, loadLateCorrected } = yield* seedSplitStock('OTHER', 25);

            yield* Effect.flatMap(HistoricalExchangeRateRepository, rates =>
                rates.bulkUpsert(
                    daysBetween('2026-01-01', TODAY).map(rateDate => ({
                        sourceInstrumentId: euro.id,
                        targetInstrumentId: dollar.id,
                        rateDate,
                        rate: 2
                    }))
                )
            );
            yield* seedUnits({ accountId: account.id, units: 10, day: '2026-01-05', baseInstrumentId: euro.id, baseAmount: 500 });
            const series = yield* loadLateCorrected;

            expect(heldValues(series.points).every(value => value === 1000)).toBe(true);
        }).pipe(Effect.provide(SeriesLayer))
    );

    it.effect('values units a delayed correction restores after the whole pre-split position was sold', () =>
        Effect.gen(function* () {
            const { holding, load } = yield* seedSplitStock('SOLD', 25);

            yield* holding(10, '2026-01-05', 1000);
            yield* holding(-10, '2026-02-04', 250);
            yield* holding(30, '2026-02-09', 0, true);
            const { points } = yield* load;

            expect((yield* pointOn(points, '2026-02-04')).units).toBe(0);
            expect(points.filter(point => point.day >= '2026-02-04').every(point => point.value === 750)).toBe(true);
            expect(points.filter(point => point.day >= '2026-02-04').some(point => point.isEstimated)).toBe(false);
        }).pipe(Effect.provide(SeriesLayer))
    );

    it.effect('recognises the split adjustment the app grew for a backdated buy entered after it was first written', () =>
        Effect.gen(function* () {
            const { holding, load } = yield* seedSplitStock('GROWN', 25);

            yield* setToday('2026-01-05');
            yield* holding(10, '2026-01-05', 1000);
            yield* setToday(SPLIT_DAY);
            yield* holding(36, SPLIT_DAY, 0, true);
            yield* setToday('2026-03-01');
            yield* holding(2, '2026-01-20', 200);
            yield* setToday(TODAY);
            const series = yield* load;

            expect(series.splitAdjustments.map(adjustment => adjustment.units)).toStrictEqual([36]);
            expect(new Set(heldValues(series.points, '2026-01-20'))).toStrictEqual(new Set([1200]));
        }).pipe(Effect.provide(SeriesLayer))
    );

    it.effect('leaves a trade unsettled while its cost has no exchange rate dated on or before its day', () =>
        Effect.gen(function* () {
            const euro = yield* requireInstrumentByCode('EUR');
            const dollar = yield* requireInstrumentByCode('USD');
            const stock = yield* seedStock('EUROQ', 'EUR');
            const account = yield* testSeedService.account({ instrumentId: stock.id, type: AccountTypeEnum.STOCKS });

            yield* setToday(TODAY);
            yield* seedPrices(stock.id, euro.id, daysBetween('2026-01-01', TODAY), 25);
            yield* seedSplit(stock.id, SPLIT_DAY, 4);
            yield* Db.query(db => db.delete(HistoricalExchangeRateEntityTable));
            yield* Effect.flatMap(HistoricalExchangeRateRepository, rates =>
                rates.bulkUpsert([{ sourceInstrumentId: dollar.id, targetInstrumentId: euro.id, rateDate: TODAY, rate: 0.9 }])
            );
            yield* seedUnits({ accountId: account.id, units: 10, day: '2026-01-05', baseInstrumentId: dollar.id, baseAmount: 1000 });
            const holdings = yield* Effect.flatMap(WealthSeriesService, service => service.loadSplitHoldings(euro.id, [account]));

            expect(holdings.flatMap(holding => holding.movements.map(movement => movement.isPriceSettled))).toStrictEqual([false]);
        }).pipe(Effect.provide(SeriesLayer))
    );
});
