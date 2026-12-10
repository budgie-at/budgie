import { CurrencyEnum, InstrumentRepository, InstrumentTypeEnum } from '@budgie/contracts';
import * as Cache from 'effect/Cache';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined, isPositiveNumber } from '@rnw-community/shared';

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
        const IDENTITY_RATE: PriceLookupType = () => Effect.succeed(1);
        const MISSING_RATE: PriceLookupType = () => Effect.succeed(null);
        const BASE_PRICE: LatestPriceInterface = { price: 1, isEstimated: false };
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
            const endEpochDay = dayToEpochDay(toDay);
            const length = endEpochDay - startEpochDay + 1;
            const days = isPositiveNumber(length) ? Array.from({ length }, (_, index) => epochDayToDay(startEpochDay + index)) : [];

            if (dayRangeCache.size >= MAX_DAY_RANGE_CACHE) {
                const oldestKey = dayRangeCache.keys().next().value;

                if (isDefined(oldestKey)) {
                    dayRangeCache.delete(oldestKey);
                }
            }

            dayRangeCache.set(cacheKey, days);

            return days;
        };

        const memoize = (lookup: PriceLookupType) =>
            Effect.map(Cache.make({ capacity: Number.MAX_SAFE_INTEGER, lookup }), cache => {
                const memoized: PriceLookupType = day => Cache.get(cache, day);

                return memoized;
            });

        const buildSeries = Effect.fnUntraced(function* (
            samples: readonly PriceSampleInterface[],
            rule: Pick<PriceSeriesInterface, 'carryDays' | 'isEstimable' | 'isNearest' | 'isPegged'>,
            lookups: Pick<PriceSeriesInterface, 'quoteToBase' | 'bridgePrice' | 'fallbackPrice'>,
            hasDatedRate: PriceSeriesInterface['hasDatedRate'] = ALWAYS_DATED
        ) {
            const series: PriceSeriesInterface = {
                ...rule,
                days: samples.map(sample => sample.day),
                prices: samples.map(sample => sample.price),
                quoteToBase: yield* memoize(lookups.quoteToBase),
                bridgePrice: yield* memoize(lookups.bridgePrice),
                fallbackPrice: yield* memoize(lookups.fallbackPrice),
                hasDatedRate,
                lastBridgeDay: NO_BRIDGE_DAY
            };

            return series;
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

        const findQuoteInstrumentId = (instrumentId: number, baseInstrumentId: number) =>
            Effect.map(instrumentRepository.findById(instrumentId), instrument => instrument?.quoteInstrumentId ?? baseInstrumentId);

        const resolvePoint = Effect.fnUntraced(function* (series: PriceSeriesInterface, day: string) {
            const beforeIndex = findLastIndexOnOrBefore(series.days, day);
            const beforeDay = series.days[beforeIndex];
            const afterDay = series.days[beforeIndex + 1];
            const beforeGap = isDefined(beforeDay) ? gapInDays(day, beforeDay) : Number.POSITIVE_INFINITY;
            const afterGap = isDefined(afterDay) ? gapInDays(afterDay, day) : Number.POSITIVE_INFINITY;
            const nearestGap = Math.min(beforeGap, afterGap);
            const pricedGap = series.isNearest ? nearestGap : beforeGap;
            const index = series.isNearest && afterGap < beforeGap ? beforeIndex + 1 : beforeIndex;
            const quoteRate = pricedGap <= series.carryDays ? yield* series.quoteToBase(day) : null;
            const samplePrice = series.prices[index];

            if (isDefined(samplePrice) && isDefined(quoteRate)) {
                const priced: PricePointInterface = {
                    price: samplePrice * quoteRate,
                    isEstimated: false,
                    isFarEstimated: false,
                    sourceDay: series.days[index] ?? null
                };

                return priced;
            }

            const bridgedPrice = yield* series.bridgePrice(day);

            if (isDefined(bridgedPrice)) {
                const bridged: PricePointInterface = { price: bridgedPrice, isEstimated: false, isFarEstimated: false, sourceDay: null };

                return bridged;
            }

            const fallback: PricePointInterface = {
                price: yield* series.fallbackPrice(day),
                isEstimated: series.isEstimable,
                isFarEstimated: series.isEstimable && nearestGap > FAR_ESTIMATE_DAYS,
                sourceDay: null
            };

            return fallback;
        });

        const makeSeriesLoader = Effect.fn('DailyValuationService.makeSeriesLoader')(function* (
            baseInstrumentId: number,
            fromDay: string,
            toDay: string
        ) {
            const seriesFromDay = shiftDay(fromDay, -FUND_PRICE_CARRY_DAYS);
            const navToDay = shiftDay(toDay, FUND_PRICE_CARRY_DAYS);
            const rates = yield* entryBaseValuationService.makeRangeRates(seriesFromDay, navToDay);
            const instrumentById = yield* Cache.make({
                capacity: Number.MAX_SAFE_INTEGER,
                lookup: (id: number) => instrumentRepository.findById(id)
            });
            const instrumentByCode = yield* Cache.make({
                capacity: Number.MAX_SAFE_INTEGER,
                lookup: (code: string) => instrumentRepository.findByCode(code)
            });
            const rateOnDay =
                (instrumentId: number): PriceLookupType =>
                day =>
                    instrumentId === baseInstrumentId ? Effect.succeed(1) : rates.rate(instrumentId, baseInstrumentId, day);
            const hasDatedRateOf =
                (instrumentId: number): PriceSeriesInterface['hasDatedRate'] =>
                day =>
                    Effect.map(rates.datedRate(instrumentId, baseInstrumentId, day), isDefined);

            const loadFundSeries = Effect.fnUntraced(function* (fundInstrumentId: number) {
                const hryvnia = yield* Cache.get(instrumentByCode, CurrencyEnum.UAH);
                const rule = { carryDays: FUND_PRICE_CARRY_DAYS, isNearest: true, isEstimable: true, isPegged: false };
                const fallbackPrice = rateOnDay(fundInstrumentId);

                if (!isDefined(hryvnia)) {
                    return yield* buildSeries(NO_SAMPLES, rule, { quoteToBase: MISSING_RATE, bridgePrice: MISSING_RATE, fallbackPrice });
                }

                const navSamples = yield* loadMarketSamples(fundInstrumentId, hryvnia.id, seriesFromDay, navToDay);

                return yield* buildSeries(
                    navSamples,
                    rule,
                    { quoteToBase: rateOnDay(hryvnia.id), bridgePrice: MISSING_RATE, fallbackPrice },
                    hasDatedRateOf(hryvnia.id)
                );
            });

            const loadMarketSeries = Effect.fnUntraced(function* (instrument: PricedInstrumentType) {
                const explicitQuoteInstrumentId = (yield* Cache.get(instrumentById, instrument.id))?.quoteInstrumentId;
                const quoteInstrumentId = explicitQuoteInstrumentId ?? baseInstrumentId;
                const samples = yield* loadMarketSamples(instrument.id, quoteInstrumentId, seriesFromDay, toDay);
                const isStablecoin = STABLECOIN_CODES.has(instrument.code);
                const dollar = isStablecoin ? yield* Cache.get(instrumentByCode, CurrencyEnum.USD) : null;
                const stablecoinRate = isDefined(dollar) ? rateOnDay(dollar.id) : MISSING_RATE;
                const isKlinesBridged = instrument.type === InstrumentTypeEnum.CRYPTO && !isDefined(explicitQuoteInstrumentId);
                const bridgePrice: PriceLookupType = day => rates.usdtBridgedRate(instrument.id, baseInstrumentId, day);
                const tether = isKlinesBridged ? yield* Cache.get(instrumentByCode, USDT_INSTRUMENT_CODE) : null;
                const hasDatedRate: PriceSeriesInterface['hasDatedRate'] = (day, sourceDay) =>
                    hasDatedRateOf(isDefined(sourceDay) || !isDefined(tether) ? quoteInstrumentId : tether.id)(day, sourceDay);

                const series = yield* buildSeries(
                    samples,
                    { carryDays: CRYPTO_PRICE_CARRY_DAYS, isNearest: false, isEstimable: true, isPegged: isStablecoin },
                    {
                        quoteToBase: rateOnDay(quoteInstrumentId),
                        bridgePrice: isKlinesBridged ? bridgePrice : MISSING_RATE,
                        fallbackPrice: isStablecoin ? stablecoinRate : rateOnDay(instrument.id)
                    },
                    hasDatedRate
                );
                const bridged: PriceSeriesInterface = isDefined(tether)
                    ? { ...series, lastBridgeDay: day => rates.rateDayOnOrBefore(instrument.id, tether.id, day) }
                    : series;

                return bridged;
            });

            const loadRaw = (instrument: PricedInstrumentType) => {
                if (instrument.id === baseInstrumentId || instrument.type === InstrumentTypeEnum.FIAT) {
                    return buildSeries(
                        NO_SAMPLES,
                        { carryDays: 0, isNearest: false, isEstimable: false, isPegged: false },
                        { quoteToBase: IDENTITY_RATE, bridgePrice: MISSING_RATE, fallbackPrice: rateOnDay(instrument.id) },
                        hasDatedRateOf(instrument.id)
                    );
                }

                return instrument.type === InstrumentTypeEnum.FUND ? loadFundSeries(instrument.id) : loadMarketSeries(instrument);
            };
            const seriesByInstrument = yield* Cache.make({
                capacity: Number.MAX_SAFE_INTEGER,
                lookup: loadRaw
            });
            const load = (instrument: PricedInstrumentType) => Cache.get(seriesByInstrument, instrument);
            const loadUnbridged = (instrument: PricedInstrumentType) =>
                Effect.map(load(instrument), (series): PriceSeriesInterface => ({
                    ...series,
                    bridgePrice: MISSING_RATE,
                    lastBridgeDay: NO_BRIDGE_DAY
                }));

            return {
                rateOnDay,
                hasDatedRate: hasDatedRateOf,
                load,
                loadUnbridged
            };
        });

        const findLatestFundPrice = Effect.fnUntraced(function* (fundInstrumentId: number, baseInstrumentId: number) {
            const hryvnia = yield* instrumentRepository.findByCode(CurrencyEnum.UAH);
            const nav = isDefined(hryvnia) ? yield* dailyPriceRepository.findLatest(fundInstrumentId, hryvnia.id) : null;
            const rate = isDefined(hryvnia) ? yield* findLatestRate(hryvnia.id, baseInstrumentId) : null;
            const latest: LatestPriceInterface = {
                price: isDefined(nav) && isDefined(rate) ? nav.price * rate : null,
                isEstimated: false
            };

            return latest;
        });

        const findLatestMarketPrice = Effect.fnUntraced(function* (instrumentId: number, baseInstrumentId: number) {
            const quoteInstrumentId = yield* findQuoteInstrumentId(instrumentId, baseInstrumentId);
            const quoteRate = yield* findLatestRate(quoteInstrumentId, baseInstrumentId);
            const rate = yield* findLatestRate(instrumentId, quoteInstrumentId);

            if (isDefined(rate) && isDefined(quoteRate)) {
                const priced: LatestPriceInterface = { price: rate * quoteRate, isEstimated: false };

                return priced;
            }

            const latest = yield* dailyPriceRepository.findLatest(instrumentId, quoteInstrumentId);
            const estimated: LatestPriceInterface = {
                price: isDefined(latest) && isDefined(quoteRate) ? latest.price * quoteRate : null,
                isEstimated: true
            };

            return estimated;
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

                const days = buildDayRange(fromDay, toDay);
                const daily: DailyUnitsInterface[] = [];

                for (const day of days) {
                    units += deltas.get(day) ?? 0;
                    daily.push({ day, units });
                }

                return daily;
            },

            resolve: Effect.fn('DailyValuationService.resolve')(resolvePoint),

            resolveDays: Effect.fn('DailyValuationService.resolveDays')((series: PriceSeriesInterface, days: readonly string[]) =>
                Effect.forEach(days, day => resolvePoint(series, day))
            ),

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
                    const fiat: LatestPriceInterface = {
                        price: yield* findLatestRate(instrument.id, baseInstrumentId),
                        isEstimated: false
                    };

                    return fiat;
                }

                if (instrument.type === InstrumentTypeEnum.FUND) {
                    return yield* findLatestFundPrice(instrument.id, baseInstrumentId);
                }

                return yield* findLatestMarketPrice(instrument.id, baseInstrumentId);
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
