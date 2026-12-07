import { AccountTypeEnum } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { WealthSeriesService } from '../src/wealth/service/wealth-series.service';

import { requireInstrumentByCode, TestLayer, testSeedService } from './test-context';
import { daysBetween, pointOn, seedPrices, seedSplit, seedStock, seedUnits, setToday, WealthLayer } from './wealth-test-kit';

import type { WealthSeriesPointInterface } from '../src/wealth/interface/wealth-series-point.interface';

const SeriesLayer = WealthLayer.pipe(Layer.provideMerge(TestLayer));

const TODAY = '2026-03-31';
const SPLIT_DAY = '2026-02-02';
const SECOND_SPLIT_DAY = '2026-03-02';

const seedSplitStock = Effect.fnUntraced(function* (symbol: string, price: number) {
    const dollar = yield* requireInstrumentByCode('USD');
    const stock = yield* seedStock(symbol, 'USD');
    const account = yield* testSeedService.account({ instrumentId: stock.id, type: AccountTypeEnum.STOCKS });

    yield* setToday(TODAY);
    yield* seedPrices(stock.id, dollar.id, daysBetween('2026-01-01', TODAY), price);
    yield* seedSplit(stock.id, SPLIT_DAY, 4);

    const holding = (units: number, day: string, baseAmount: number, isAdjustment = false) =>
        seedUnits({ accountId: account.id, units, day, baseInstrumentId: dollar.id, baseAmount, isAdjustment });
    const load = Effect.flatMap(
        Effect.flatMap(WealthSeriesService, service => service.load(dollar.id, '2026-01-01')),
        ([series]) => Effect.fromNullishOr(series)
    );

    return { stock, account, holding, load };
});

const heldValues = (points: readonly WealthSeriesPointInterface[]) =>
    points.filter(point => point.day >= '2026-01-05').map(point => point.value);

describe('wealth valuation series', () => {
    it.effect('shows no jump in value across a 4:1 split recorded by the split adjustment', () =>
        Effect.gen(function* () {
            const { holding, load } = yield* seedSplitStock('SPLT', 25);

            yield* holding(10, '2026-01-05', 1000);
            const adjustment = yield* holding(30, SPLIT_DAY, 0, true);
            const series = yield* load;

            expect(series.splitAdjustments).toStrictEqual([
                { entryId: adjustment.id, day: SPLIT_DAY, splitDay: SPLIT_DAY, ratio: 4, units: 30 }
            ]);
            expect(new Set(heldValues(series.points))).toStrictEqual(new Set([1000]));
            expect(series.points.some(point => point.day >= '2026-01-05' && point.isEstimated)).toBe(false);
            expect((yield* pointOn(series.points, '2026-02-01')).units).toBe(10);
            expect((yield* pointOn(series.points, SPLIT_DAY)).units).toBe(40);
        }).pipe(Effect.provide(SeriesLayer))
    );

    it.effect('keeps every held day at the same value when the user corrects a split by hand days later', () =>
        Effect.gen(function* () {
            const { holding, load } = yield* seedSplitStock('LATE', 25);

            yield* holding(10, '2026-01-05', 1000);
            const adjustment = yield* holding(30, '2026-02-09', 0, true);
            const series = yield* load;

            expect(series.splitAdjustments).toStrictEqual([
                { entryId: adjustment.id, day: '2026-02-09', splitDay: SPLIT_DAY, ratio: 4, units: 30 }
            ]);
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
                { entryId: adjustment.id, day: '2026-03-10', splitDay: SECOND_SPLIT_DAY, ratio: 40, units: 39 }
            ]);
            expect(heldValues(series.points).every(value => value === 100)).toBe(true);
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

    it.effect('ignores a trade cost recorded in another base currency when recognising a split', () =>
        Effect.gen(function* () {
            const euro = yield* requireInstrumentByCode('EUR');
            const { account, holding, load } = yield* seedSplitStock('OTHER', 25);

            yield* seedUnits({ accountId: account.id, units: 10, day: '2026-01-05', baseInstrumentId: euro.id, baseAmount: 1000 });
            yield* holding(30, '2026-02-09', 0, true);

            expect((yield* load).splitAdjustments).toStrictEqual([]);
        }).pipe(Effect.provide(SeriesLayer))
    );
});
