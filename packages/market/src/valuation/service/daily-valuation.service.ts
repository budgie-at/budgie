import { CurrencyEnum, InstrumentRepository, InstrumentTypeEnum } from '@budgie/contracts';
import * as Cache from 'effect/Cache';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined, isEmptyArray, isPositiveNumber } from '@rnw-community/shared';

import { USDT_INSTRUMENT_CODE } from '../../@generic/constant/usdt-instrument-code.constant';
import { dayToEpochDay } from '../../@generic/utils/day-to-epoch-day.util';
import { findLastIndexOnOrBefore } from '../../@generic/utils/find-last-index-on-or-before.util';
import { formatUtcDay } from '../../@generic/utils/format-utc-day.util';
import { ExchangeRateRepository } from '../../exchange-rate/repository/exchange-rate.repository';
import { InstrumentDailyMarketPriceRepository } from '../../market-data/repository/instrument-daily-market-price.repository';
import { CRYPTO_PRICE_CARRY_DAYS, FUND_PRICE_CARRY_DAYS } from '../constant/price-carry-days.constant';
import { STABLECOIN_CODES } from '../constant/stablecoin-codes.constant';

import { EntryBaseValuationService } from './entry-base-valuation.service';

import type { DailyUnitsInterface } from '../interface/daily-units.interface';
import type { LatestPriceInterface } from '../interface/latest-price.interface';
import type { PricePointInterface } from '../interface/price-point.interface';
import type { PriceSampleInterface } from '../interface/price-sample.interface';
import type { PriceSeriesInterface } from '../interface/price-series.interface';
import type { SyncPriceSeriesInterface } from '../interface/sync-price-series.interface';
import type { SyncRangeRatesInterface } from '../interface/sync-range-rates.interface';
import type { PriceLookupType } from '../type/price-lookup.type';
import type { PricedInstrumentType } from '../type/priced-instrument.type';

export class DailyValuationService extends Context.Service<DailyValuationService>()('@budgie/market/DailyValuationService', {
    make: Effect.gen(function* () {
        const dailyPriceRepository = yield* InstrumentDailyMarketPriceRepository;
        const exchangeRateRepository = yield* ExchangeRateRepository;
        const instrumentRepository = yield* InstrumentRepository;
        const entryBaseValuationService = yield* EntryBaseValuationService;
        const MS_PER_DAY = 86_400_000;
        const MAX_DAY_RANGE_CACHE = 16;
        const FAR_ESTIMATE_DAYS = 30;
        const NO_SAMPLES: readonly PriceSampleInterface[] = [];
        const NO_EPOCHS: readonly number[] = [];
        const IDENTITY_RATE: PriceLookupType = () => Effect.succeed(1);
        const MISSING_RATE: PriceLookupType = () => Effect.succeed(null);
        const SYNC_MISSING_RATE = () => null;
        const BASE_PRICE: LatestPriceInterface = { price: 1, isEstimated: false };
        const IDENTITY_POINT: PricePointInterface = { price: 1, isEstimated: false, isFarEstimated: false, sourceDay: null };
        const ALWAYS_DATED: PriceSeriesInterface['hasDatedRate'] = () => Effect.succeed(true);
        const NO_BRIDGE_DAY: PriceSeriesInterface['lastBridgeDay'] = () => Effect.succeed(null);
        const dayRangeCache = new Map<string, readonly string[]>();

        const epochDayToDay = (epochDay: number): string => formatUtcDay(new Date(epochDay * MS_PER_DAY));
        const gapInDays = (laterDay: string, earlierDay: string) => dayToEpochDay(laterDay) - dayToEpochDay(earlierDay);
        const shiftDay = (day: string, days: number) => epochDayToDay(dayToEpochDay(day) + days);

        const buildDayRange = (fromDay: string, toDay: string): readonly string[] => {
            const cacheKey = `${fromDay}:${toDay}`;
            const cached = dayRangeCache.get(cacheKey);

            if (isDefined(cached)) {
                return cached;
            }

            const startEpochDay = dayToEpochDay(fromDay);
            const length = dayToEpochDay(toDay) - startEpochDay + 1;
            const days = isPositiveNumber(length) ? Array.from({ length }, (_, index) => epochDayToDay(startEpochDay + index)) : [];

            if (dayRangeCache.size >= MAX_DAY_RANGE_CACHE) {
                dayRangeCache.delete(dayRangeCache.keys().next().value ?? '');
            }

            dayRangeCache.set(cacheKey, days);

            return days;
        };

        const memoize = (lookup: PriceLookupType) =>
            Effect.map(Cache.make({ capacity: Number.MAX_SAFE_INTEGER, lookup }), cache => (day: string) => Cache.get(cache, day));

        const buildSeries = Effect.fnUntraced(function* (
            samples: readonly PriceSampleInterface[],
            rule: Pick<PriceSeriesInterface, 'carryDays' | 'isEstimable' | 'isNearest' | 'isPegged'>,
            lookups: Pick<PriceSeriesInterface, 'quoteToBase' | 'bridgePrice' | 'fallbackPrice'>,
            hasDatedRate: PriceSeriesInterface['hasDatedRate'] = ALWAYS_DATED
        ) {
            return {
                ...rule,
                days: samples.map(sample => sample.day),
                prices: samples.map(sample => sample.price),
                quoteToBase: yield* memoize(lookups.quoteToBase),
                bridgePrice: yield* memoize(lookups.bridgePrice),
                fallbackPrice: yield* memoize(lookups.fallbackPrice),
                hasDatedRate,
                lastBridgeDay: NO_BRIDGE_DAY
            };
        });

        const loadMarketSamples = Effect.fnUntraced(function* (
            instrumentId: number,
            quoteInstrumentId: number,
            fromDay: string,
            toDay: string
        ) {
            const earlier = yield* dailyPriceRepository.findForDateOrBefore(instrumentId, quoteInstrumentId, fromDay);
            const inRange = yield* dailyPriceRepository.findInDateRange(instrumentId, quoteInstrumentId, fromDay, toDay);
            const samples = inRange.map(row => ({ day: row.priceDate, price: row.price }));

            return isDefined(earlier) && earlier.priceDate < fromDay
                ? [{ day: earlier.priceDate, price: earlier.price }, ...samples]
                : samples;
        });

        const preloadMarketSampleState = Effect.fnUntraced(function* (
            preloadInstruments: readonly PricedInstrumentType[] | null,
            syncRates: SyncRangeRatesInterface | null,
            baseInstrumentId: number,
            window: { readonly fromDay: string; readonly toDay: string }
        ) {
            const pairSet = new Set<string>();
            const samplesByPair = new Map<string, PriceSampleInterface[]>();
            if (!isDefined(preloadInstruments) || !isDefined(syncRates)) {
                return { pairSet, samplesByPair };
            }
            const hryvniaId = syncRates.instrumentByCode(CurrencyEnum.UAH)?.id ?? null;
            const marketIds = new Set<number>();
            const quoteIds = new Set<number>();
            for (const instrument of preloadInstruments) {
                if (instrument.id !== baseInstrumentId && instrument.type !== InstrumentTypeEnum.FIAT) {
                    const quoteId =
                        instrument.type === InstrumentTypeEnum.FUND
                            ? hryvniaId
                            : (syncRates.instrumentById(instrument.id)?.quoteInstrumentId ?? baseInstrumentId);
                    if (isDefined(quoteId)) {
                        marketIds.add(instrument.id);
                        quoteIds.add(quoteId);
                        pairSet.add(`${instrument.id}:${quoteId}`);
                    }
                }
            }
            if (marketIds.size === 0 || quoteIds.size === 0) {
                return { pairSet, samplesByPair };
            }
            const [inRangeRows, beforeRows] = yield* Effect.all(
                [
                    dailyPriceRepository.findInDateRangeByInstrumentIds([...marketIds], [...quoteIds], window.fromDay, window.toDay),
                    dailyPriceRepository.findLatestBeforeByInstrumentIds([...marketIds], [...quoteIds], window.fromDay)
                ],
                { concurrency: 'unbounded' }
            );
            for (const row of [...beforeRows, ...inRangeRows]) {
                const key = `${row.instrumentId}:${row.quoteInstrumentId}`;
                const list = samplesByPair.get(key) ?? [];

                list.push({ day: row.priceDate, price: row.price });
                samplesByPair.set(key, list);
            }

            return { pairSet, samplesByPair };
        });

        const findLatestRate = Effect.fnUntraced(function* (instrumentId: number, baseInstrumentId: number) {
            if (instrumentId === baseInstrumentId) {
                return 1;
            }

            const direct = yield* exchangeRateRepository.findByBaseAndQuoteIds(instrumentId, baseInstrumentId);

            if (isDefined(direct)) {
                return direct.rate;
            }

            const inverse = yield* exchangeRateRepository.findByBaseAndQuoteIds(baseInstrumentId, instrumentId);

            return isDefined(inverse) && isPositiveNumber(inverse.rate) ? 1 / inverse.rate : null;
        });

        const buildDirectPoint = (price: number, sourceDay: string | null): PricePointInterface => ({
            price,
            isEstimated: false,
            isFarEstimated: false,
            sourceDay
        });

        const resolveSamplePoint = (series: PriceSeriesInterface, index: number, quoteRate: number | null) => {
            const samplePrice = series.prices[index];

            return isDefined(samplePrice) && isDefined(quoteRate)
                ? buildDirectPoint(samplePrice * quoteRate, series.days[index] ?? null)
                : null;
        };

        const buildFallbackPoint = (
            series: PriceSeriesInterface,
            nearestGap: number,
            bridgedPrice: number | null,
            fallbackPrice: number | null
        ): PricePointInterface =>
            isDefined(bridgedPrice)
                ? buildDirectPoint(bridgedPrice, null)
                : {
                      price: fallbackPrice,
                      isEstimated: series.isEstimable,
                      isFarEstimated: series.isEstimable && nearestGap > FAR_ESTIMATE_DAYS,
                      sourceDay: null
                  };

        const resolvePointSync = (
            series: PriceSeriesInterface,
            sync: SyncPriceSeriesInterface,
            day: string,
            dayEpoch: number
        ): PricePointInterface => {
            if (sync.isIdentity) {
                return IDENTITY_POINT;
            }

            const beforeIndex = findLastIndexOnOrBefore(series.days, day);
            const beforeEpoch = sync.dayEpochs[beforeIndex];
            const afterEpoch = sync.dayEpochs[beforeIndex + 1];
            const beforeGap = isDefined(beforeEpoch) ? dayEpoch - beforeEpoch : Number.POSITIVE_INFINITY;
            const afterGap = isDefined(afterEpoch) ? afterEpoch - dayEpoch : Number.POSITIVE_INFINITY;
            const nearestGap = Math.min(beforeGap, afterGap);
            const index = series.isNearest && afterGap < beforeGap ? beforeIndex + 1 : beforeIndex;
            const quoteRate = (series.isNearest ? nearestGap : beforeGap) <= series.carryDays ? sync.quoteToBase(day) : null;
            const samplePoint = resolveSamplePoint(series, index, quoteRate);

            if (isDefined(samplePoint)) {
                return samplePoint;
            }

            const bridgedPrice = sync.bridgePrice(day);

            return buildFallbackPoint(series, nearestGap, bridgedPrice, isDefined(bridgedPrice) ? null : sync.fallbackPrice(day));
        };

        const resolvePoint = Effect.fnUntraced(function* (series: PriceSeriesInterface, day: string) {
            const beforeIndex = findLastIndexOnOrBefore(series.days, day);
            const beforeDay = series.days[beforeIndex];
            const afterDay = series.days[beforeIndex + 1];
            const beforeGap = isDefined(beforeDay) ? gapInDays(day, beforeDay) : Number.POSITIVE_INFINITY;
            const afterGap = isDefined(afterDay) ? gapInDays(afterDay, day) : Number.POSITIVE_INFINITY;
            const nearestGap = Math.min(beforeGap, afterGap);
            const index = series.isNearest && afterGap < beforeGap ? beforeIndex + 1 : beforeIndex;
            const quoteRate = (series.isNearest ? nearestGap : beforeGap) <= series.carryDays ? yield* series.quoteToBase(day) : null;
            const samplePoint = resolveSamplePoint(series, index, quoteRate);

            if (isDefined(samplePoint)) {
                return samplePoint;
            }

            const bridgedPrice = yield* series.bridgePrice(day);

            return buildFallbackPoint(series, nearestGap, bridgedPrice, isDefined(bridgedPrice) ? null : yield* series.fallbackPrice(day));
        });

        const makeSeriesLoader = Effect.fn('DailyValuationService.makeSeriesLoader')(function* (
            baseInstrumentId: number,
            fromDay: string,
            toDay: string,
            preloadInstruments?: readonly PricedInstrumentType[]
        ) {
            const seriesFromDay = shiftDay(fromDay, -FUND_PRICE_CARRY_DAYS);
            const navToDay = shiftDay(toDay, FUND_PRICE_CARRY_DAYS);
            const navWindow = { fromDay: seriesFromDay, toDay: navToDay };
            const marketWindow = { fromDay: seriesFromDay, toDay };
            const rates = yield* entryBaseValuationService.makeRangeRates(
                seriesFromDay,
                navToDay,
                isDefined(preloadInstruments) ? [baseInstrumentId, ...preloadInstruments.map(instrument => instrument.id)] : NO_EPOCHS
            );
            const syncRates = rates.sync ?? null;
            const marketSampleState = yield* preloadMarketSampleState(preloadInstruments ?? null, syncRates, baseInstrumentId, navWindow);
            const instrumentById = yield* Cache.make({
                capacity: Number.MAX_SAFE_INTEGER,
                lookup: (id: number) => instrumentRepository.findById(id)
            });
            const instrumentByCode = yield* Cache.make({
                capacity: Number.MAX_SAFE_INTEGER,
                lookup: (code: string) => instrumentRepository.findByCode(code)
            });
            const getInstrumentById = (id: number) =>
                isDefined(syncRates) && syncRates.isPreloaded(id)
                    ? Effect.succeed(syncRates.instrumentById(id))
                    : Cache.get(instrumentById, id);
            const getInstrumentByCode = (code: string) => {
                const cached = syncRates?.instrumentByCode(code);

                return isDefined(cached) ? Effect.succeed(cached) : Cache.get(instrumentByCode, code);
            };
            const loadSamples = (instrumentId: number, quoteInstrumentId: number, maxDay: string) => {
                const key = `${instrumentId}:${quoteInstrumentId}`;
                if (!marketSampleState.pairSet.has(key)) {
                    return loadMarketSamples(instrumentId, quoteInstrumentId, seriesFromDay, maxDay);
                }
                const samples = marketSampleState.samplesByPair.get(key) ?? NO_SAMPLES;

                return Effect.succeed(maxDay < navToDay ? samples.filter(sample => sample.day <= maxDay) : samples);
            };
            const rateOnDay =
                (instrumentId: number): PriceLookupType =>
                day =>
                    instrumentId === baseInstrumentId ? Effect.succeed(1) : rates.rate(instrumentId, baseInstrumentId, day);
            const attachSync = (
                series: PriceSeriesInterface,
                ready: SyncRangeRatesInterface | null,
                window: { readonly fromDay: string; readonly toDay: string },
                config: {
                    readonly quoteId: number | null;
                    readonly fallbackId: number | null;
                    readonly bridgeId?: number | null;
                    readonly sampleDatedId?: number | null;
                    readonly fallbackDatedId?: number | null;
                    readonly isIdentity?: boolean;
                }
            ): PriceSeriesInterface => {
                if (!isDefined(ready)) {
                    return series;
                }

                const {
                    quoteId,
                    fallbackId,
                    bridgeId = null,
                    sampleDatedId = quoteId,
                    fallbackDatedId = sampleDatedId,
                    isIdentity = false
                } = config;
                const rateFn = (id: number | null) => {
                    if (!isDefined(id)) {
                        return SYNC_MISSING_RATE;
                    }

                    return id === baseInstrumentId ? () => 1 : (day: string) => ready.rate(id, baseInstrumentId, day);
                };
                const vecFn = (id: number | null) =>
                    isDefined(id) ? (days: readonly string[]) => ready.resolveRates(id, baseInstrumentId, days) : SYNC_MISSING_RATE;
                const datedIdFor = (isSample: boolean) => (isSample ? sampleDatedId : fallbackDatedId);
                const needsDated = (id: number | null): id is number => isDefined(id) && id !== baseInstrumentId;

                return {
                    ...series,
                    sync: {
                        ...window,
                        isIdentity,
                        dayEpochs: isIdentity || isEmptyArray(series.days) ? NO_EPOCHS : series.days.map(dayToEpochDay),
                        quoteToBase: rateFn(quoteId),
                        bridgePrice: isDefined(bridgeId)
                            ? day => ready.usdtBridgedRate(bridgeId, baseInstrumentId, day)
                            : SYNC_MISSING_RATE,
                        fallbackPrice: rateFn(fallbackId),
                        hasDatedRate: (day, sourceDay) => {
                            const targetId = datedIdFor(isDefined(sourceDay));

                            return !needsDated(targetId) || isDefined(ready.datedRate(targetId, baseInstrumentId, day));
                        },
                        resolveQuoteToBase: vecFn(quoteId),
                        resolveBridgePrice: isDefined(bridgeId)
                            ? (days, startEpochDay) => ready.resolveUsdtBridgedRates(bridgeId, baseInstrumentId, days, startEpochDay)
                            : SYNC_MISSING_RATE,
                        resolveFallbackPrice: vecFn(fallbackId),
                        resolveHasDatedRate: (days, isSampleBased) => {
                            const targetId = datedIdFor(isSampleBased);

                            return needsDated(targetId) ? ready.resolveDatedMask(targetId, baseInstrumentId, days) : null;
                        }
                    }
                };
            };
            const hasDatedRateOf =
                (id: number): PriceSeriesInterface['hasDatedRate'] =>
                day =>
                    Effect.map(rates.datedRate(id, baseInstrumentId, day), isDefined);

            const loadFundSeries = Effect.fnUntraced(function* (fundInstrumentId: number) {
                const hryvnia = yield* getInstrumentByCode(CurrencyEnum.UAH);
                const navSamples = isDefined(hryvnia) ? yield* loadSamples(fundInstrumentId, hryvnia.id, navToDay) : NO_SAMPLES;
                const series = yield* buildSeries(
                    navSamples,
                    { carryDays: FUND_PRICE_CARRY_DAYS, isNearest: true, isEstimable: true, isPegged: false },
                    {
                        quoteToBase: isDefined(hryvnia) ? rateOnDay(hryvnia.id) : MISSING_RATE,
                        bridgePrice: MISSING_RATE,
                        fallbackPrice: rateOnDay(fundInstrumentId)
                    },
                    isDefined(hryvnia) ? hasDatedRateOf(hryvnia.id) : ALWAYS_DATED
                );
                const ready = isDefined(syncRates) && syncRates.isPreloaded(fundInstrumentId) ? syncRates : null;

                return attachSync(series, ready, navWindow, { quoteId: hryvnia?.id ?? null, fallbackId: fundInstrumentId });
            });

            const loadMarketSeries = Effect.fnUntraced(function* (instrument: PricedInstrumentType) {
                const explicitQuoteInstrumentId = (yield* getInstrumentById(instrument.id))?.quoteInstrumentId;
                const quoteInstrumentId = explicitQuoteInstrumentId ?? baseInstrumentId;
                const samples = yield* loadSamples(instrument.id, quoteInstrumentId, toDay);
                const isStablecoin = STABLECOIN_CODES.has(instrument.code);
                const dollar = isStablecoin ? yield* getInstrumentByCode(CurrencyEnum.USD) : null;
                const fallbackId = isStablecoin ? (dollar?.id ?? null) : instrument.id;
                const isKlinesBridged = instrument.type === InstrumentTypeEnum.CRYPTO && !isDefined(explicitQuoteInstrumentId);
                const tether = isKlinesBridged ? yield* getInstrumentByCode(USDT_INSTRUMENT_CODE) : null;
                const ready =
                    isDefined(syncRates) && syncRates.isPreloaded(instrument.id) && syncRates.isPreloaded(quoteInstrumentId)
                        ? syncRates
                        : null;
                const series = yield* buildSeries(
                    samples,
                    { carryDays: CRYPTO_PRICE_CARRY_DAYS, isNearest: false, isEstimable: true, isPegged: isStablecoin },
                    {
                        quoteToBase: rateOnDay(quoteInstrumentId),
                        bridgePrice: isKlinesBridged ? day => rates.usdtBridgedRate(instrument.id, baseInstrumentId, day) : MISSING_RATE,
                        fallbackPrice: isDefined(fallbackId) ? rateOnDay(fallbackId) : MISSING_RATE
                    },
                    (day, sourceDay) =>
                        hasDatedRateOf(isDefined(sourceDay) || !isDefined(tether) ? quoteInstrumentId : tether.id)(day, sourceDay)
                );
                const enriched = attachSync(series, ready, marketWindow, {
                    quoteId: quoteInstrumentId,
                    fallbackId,
                    bridgeId: isKlinesBridged ? instrument.id : null,
                    fallbackDatedId: tether?.id ?? quoteInstrumentId
                });

                return isDefined(tether)
                    ? {
                          ...enriched,
                          lastBridgeDay: day =>
                              isDefined(ready) && day >= seriesFromDay && day <= navToDay
                                  ? Effect.succeed(ready.rateDayOnOrBefore(instrument.id, tether.id, day))
                                  : rates.rateDayOnOrBefore(instrument.id, tether.id, day)
                      }
                    : enriched;
            });

            const loadFiatSeries = Effect.fnUntraced(function* (instrumentId: number) {
                const ready = isDefined(syncRates) && syncRates.isPreloaded(instrumentId) ? syncRates : null;
                const series = yield* buildSeries(
                    NO_SAMPLES,
                    { carryDays: 0, isNearest: false, isEstimable: false, isPegged: false },
                    { quoteToBase: IDENTITY_RATE, bridgePrice: MISSING_RATE, fallbackPrice: rateOnDay(instrumentId) },
                    hasDatedRateOf(instrumentId)
                );

                return attachSync(series, ready, navWindow, {
                    quoteId: baseInstrumentId,
                    fallbackId: instrumentId,
                    sampleDatedId: instrumentId,
                    isIdentity: instrumentId === baseInstrumentId
                });
            });

            const loadRaw = (instrument: PricedInstrumentType) => {
                if (instrument.id === baseInstrumentId || instrument.type === InstrumentTypeEnum.FIAT) {
                    return loadFiatSeries(instrument.id);
                }

                return instrument.type === InstrumentTypeEnum.FUND ? loadFundSeries(instrument.id) : loadMarketSeries(instrument);
            };
            const seriesByInstrument = yield* Cache.make({ capacity: Number.MAX_SAFE_INTEGER, lookup: loadRaw });
            const load = (instrument: PricedInstrumentType) => Cache.get(seriesByInstrument, instrument);
            const loadUnbridged = (instrument: PricedInstrumentType) =>
                Effect.map(load(instrument), (series): PriceSeriesInterface => ({
                    ...series,
                    bridgePrice: MISSING_RATE,
                    lastBridgeDay: NO_BRIDGE_DAY,
                    ...(isDefined(series.sync) && {
                        sync: { ...series.sync, bridgePrice: SYNC_MISSING_RATE, resolveBridgePrice: SYNC_MISSING_RATE }
                    })
                }));

            return { syncRates: rates.sync, rateOnDay, hasDatedRate: hasDatedRateOf, load, loadUnbridged };
        });

        const findLatestFundPrice = Effect.fnUntraced(function* (fundInstrumentId: number, baseInstrumentId: number) {
            const hryvnia = yield* instrumentRepository.findByCode(CurrencyEnum.UAH);
            const nav = isDefined(hryvnia) ? yield* dailyPriceRepository.findLatest(fundInstrumentId, hryvnia.id) : null;
            const rate = isDefined(hryvnia) ? yield* findLatestRate(hryvnia.id, baseInstrumentId) : null;

            return { price: isDefined(nav) && isDefined(rate) ? nav.price * rate : null, isEstimated: false };
        });

        const findLatestMarketPrice = Effect.fnUntraced(function* (instrumentId: number, baseInstrumentId: number) {
            const instrument = yield* instrumentRepository.findById(instrumentId);
            const quoteInstrumentId = instrument?.quoteInstrumentId ?? baseInstrumentId;
            const quoteRate = yield* findLatestRate(quoteInstrumentId, baseInstrumentId);
            const rate = yield* findLatestRate(instrumentId, quoteInstrumentId);

            if (isDefined(rate) && isDefined(quoteRate)) {
                return { price: rate * quoteRate, isEstimated: false };
            }

            const latest = yield* dailyPriceRepository.findLatest(instrumentId, quoteInstrumentId);

            return { price: isDefined(latest) && isDefined(quoteRate) ? latest.price * quoteRate : null, isEstimated: true };
        });

        return {
            buildDayRange,

            buildDailyUnits: (movements: readonly DailyUnitsInterface[], fromDay: string, toDay: string) => {
                const deltas = new Map<string, number>();
                let units = 0;

                for (const movement of movements) {
                    if (movement.day < fromDay) {
                        units += movement.units;
                    } else if (movement.day <= toDay) {
                        deltas.set(movement.day, (deltas.get(movement.day) ?? 0) + movement.units);
                    }
                }

                const daily: DailyUnitsInterface[] = [];

                for (const day of buildDayRange(fromDay, toDay)) {
                    units += deltas.get(day) ?? 0;
                    daily.push({ day, units });
                }

                return daily;
            },

            resolve: Effect.fn('DailyValuationService.resolve')(resolvePoint),

            resolvePointSync,

            resolveDays: Effect.fn('DailyValuationService.resolveDays')(function* (series: PriceSeriesInterface, days: readonly string[]) {
                const { sync } = series;

                if (isDefined(sync) && days.every(day => day >= sync.fromDay && day <= sync.toDay)) {
                    return days.map(day => resolvePointSync(series, sync, day, dayToEpochDay(day)));
                }

                return yield* Effect.forEach(days, day => resolvePoint(series, day));
            }),

            makeSeriesLoader,

            loadSeries: Effect.fn('DailyValuationService.loadSeries')(function* (
                instrument: PricedInstrumentType,
                baseInstrumentId: number,
                fromDay: string,
                toDay: string
            ) {
                const seriesLoader = yield* makeSeriesLoader(baseInstrumentId, fromDay, toDay);

                return yield* seriesLoader.loadUnbridged(instrument);
            }),

            findLatestPrice: Effect.fn('DailyValuationService.findLatestPrice')(function* (
                instrument: PricedInstrumentType,
                baseInstrumentId: number
            ) {
                if (instrument.id === baseInstrumentId) {
                    return BASE_PRICE;
                }

                if (instrument.type === InstrumentTypeEnum.FIAT) {
                    return { price: yield* findLatestRate(instrument.id, baseInstrumentId), isEstimated: false };
                }

                return instrument.type === InstrumentTypeEnum.FUND
                    ? yield* findLatestFundPrice(instrument.id, baseInstrumentId)
                    : yield* findLatestMarketPrice(instrument.id, baseInstrumentId);
            })
        };
    })
}) {
    static readonly layer = Layer.effect(DailyValuationService, DailyValuationService.make).pipe(
        Layer.provide([
            InstrumentDailyMarketPriceRepository.layer,
            ExchangeRateRepository.layer,
            InstrumentRepository.layer,
            EntryBaseValuationService.layer
        ])
    );
}
