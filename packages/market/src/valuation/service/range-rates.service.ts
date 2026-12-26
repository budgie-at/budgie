import { CurrencyEnum, InstrumentRepository } from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined, isEmptyArray, isNotEmptyArray } from '@rnw-community/shared';

import { USDT_INSTRUMENT_CODE } from '../../@generic/constant/usdt-instrument-code.constant';
import { dayToEpochDay } from '../../@generic/utils/day-to-epoch-day.util';
import { findLastIndexOnOrBefore } from '../../@generic/utils/find-last-index-on-or-before.util';
import { ExchangeRateRepository } from '../../exchange-rate/repository/exchange-rate.repository';
import { HistoricalExchangeRateRepository } from '../../historical-exchange-rate/repository/historical-exchange-rate.repository';
import { CRYPTO_PRICE_CARRY_DAYS } from '../constant/price-carry-days.constant';

import type { SyncRangeRatesInterface } from '../interface/sync-range-rates.interface';
import type { HistoricalExchangeRateEntityInterface, InstrumentEntityInterface } from '@budgie/contracts';

export class RangeRatesService extends Context.Service<RangeRatesService>()('@budgie/market/RangeRatesService', {
    make: Effect.gen(function* () {
        const historicalExchangeRateRepository = yield* HistoricalExchangeRateRepository;
        const exchangeRateRepository = yield* ExchangeRateRepository;
        const instrumentRepository = yield* InstrumentRepository;
        const ANCHOR_CODES = [CurrencyEnum.EUR, CurrencyEnum.USD, CurrencyEnum.UAH, USDT_INSTRUMENT_CODE] as const;
        const NO_EPOCHS: readonly number[] = [];

        const getNested = <Value>(map: Map<number, Map<number, Value>>, sourceId: number, targetId: number): Value | undefined =>
            map.get(sourceId)?.get(targetId);

        const setNested = <Value>(map: Map<number, Map<number, Value>>, sourceId: number, targetId: number, value: Value) => {
            let inner = map.get(sourceId);

            if (!isDefined(inner)) {
                inner = new Map<number, Value>();
                map.set(sourceId, inner);
            }

            inner.set(targetId, value);
        };

        const registerInstruments = (
            instruments: readonly InstrumentEntityInterface[],
            byId: Map<number, InstrumentEntityInterface>,
            byCode: Map<string, InstrumentEntityInterface>
        ) => {
            for (const instrument of instruments) {
                byId.set(instrument.id, instrument);
                byCode.set(instrument.code, instrument);
            }
        };

        const buildPairSeriesMap = (
            beforeRows: readonly Pick<
                HistoricalExchangeRateEntityInterface,
                'sourceInstrumentId' | 'targetInstrumentId' | 'rateDate' | 'rate'
            >[],
            inRangeRows: readonly Pick<
                HistoricalExchangeRateEntityInterface,
                'sourceInstrumentId' | 'targetInstrumentId' | 'rateDate' | 'rate'
            >[],
            tetherId: number | null
        ) => {
            const pairSeriesMap = new Map<number, Map<number, { rateDates: string[]; epochDays: readonly number[]; rates: number[] }>>();
            const tetherEpochs = new Map<number, number[]>();

            for (const rows of [beforeRows, inRangeRows]) {
                for (const row of rows) {
                    if (isDefined(tetherId) && row.targetInstrumentId === tetherId) {
                        const epoch = dayToEpochDay(row.rateDate);
                        const epochs = tetherEpochs.get(row.sourceInstrumentId);

                        if (isDefined(epochs)) {
                            epochs.push(epoch);
                        } else {
                            tetherEpochs.set(row.sourceInstrumentId, [epoch]);
                        }
                    }

                    const existing = getNested(pairSeriesMap, row.sourceInstrumentId, row.targetInstrumentId);

                    if (isDefined(existing)) {
                        existing.rateDates.push(row.rateDate);
                        existing.rates.push(row.rate);
                    } else {
                        setNested(pairSeriesMap, row.sourceInstrumentId, row.targetInstrumentId, {
                            rateDates: [row.rateDate],
                            epochDays: NO_EPOCHS,
                            rates: [row.rate]
                        });
                    }
                }
            }

            if (isDefined(tetherId)) {
                for (const [sourceInstrumentId, epochs] of tetherEpochs) {
                    const series = getNested(pairSeriesMap, sourceInstrumentId, tetherId);

                    if (isDefined(series)) {
                        series.epochDays = epochs;
                    }
                }
            }

            return pairSeriesMap;
        };

        const buildPairNumberMap = <Row>(rows: readonly Row[], read: (row: Row) => readonly [number, number, number]) => {
            const rateMap = new Map<number, Map<number, number>>();

            for (const row of rows) {
                const [sourceId, targetId, value] = read(row);

                setNested(rateMap, sourceId, targetId, value);
            }

            return rateMap;
        };

        const resolveDirectOrInverseMap = (map: Map<number, Map<number, number>>, sourceId: number, targetId: number) => {
            const direct = getNested(map, sourceId, targetId);

            if (isDefined(direct)) {
                return direct;
            }

            const inverse = getNested(map, targetId, sourceId);

            return isDefined(inverse) ? 1 / inverse : null;
        };

        const scanRateDates = (rateDates: readonly string[], days: readonly string[], onDay: (index: number, cursor: number) => void) => {
            if (isEmptyArray(days)) {
                return;
            }

            const rateLength = rateDates.length;
            let cursor = findLastIndexOnOrBefore(rateDates, days[0]);

            for (let index = 0; index < days.length; index += 1) {
                const day = days[index];

                while (cursor + 1 < rateLength && rateDates[cursor + 1] <= day) {
                    cursor += 1;
                }

                onDay(index, cursor);
            }
        };

        const fillOnOrBefore = (
            series: { readonly rateDates: readonly string[]; readonly rates: readonly number[] },
            days: readonly string[]
        ): Float64Array => {
            const values = new Float64Array(days.length);

            scanRateDates(series.rateDates, days, (index, cursor) => {
                values[index] = cursor >= 0 ? series.rates[cursor] : Number.NaN;
            });

            return values;
        };

        const readLegValue = (isEuro: boolean, vector: Float64Array | null, index: number) => {
            if (isEuro) {
                return 1;
            }

            return isDefined(vector) ? vector[index] : Number.NaN;
        };

        const loadInstruments = Effect.fnUntraced(function* (instrumentIds: readonly number[]) {
            const uniqueIds = [...new Set(instrumentIds)];
            const [requestedInstruments, anchorInstruments] = yield* Effect.all(
                [instrumentRepository.findByIds(uniqueIds), instrumentRepository.findByCodes(ANCHOR_CODES)],
                { concurrency: 'unbounded' }
            );
            const instrumentByIdMap = new Map<number, InstrumentEntityInterface>();
            const instrumentByCodeMap = new Map<string, InstrumentEntityInterface>();

            registerInstruments(requestedInstruments, instrumentByIdMap, instrumentByCodeMap);
            registerInstruments(anchorInstruments, instrumentByIdMap, instrumentByCodeMap);

            const missingQuoteIds = new Set<number>();

            for (const instrument of instrumentByIdMap.values()) {
                if (isDefined(instrument.quoteInstrumentId) && !instrumentByIdMap.has(instrument.quoteInstrumentId)) {
                    missingQuoteIds.add(instrument.quoteInstrumentId);
                }
            }

            if (isNotEmptyArray([...missingQuoteIds])) {
                const quoteInstruments = yield* instrumentRepository.findByIds([...missingQuoteIds]);

                registerInstruments(quoteInstruments, instrumentByIdMap, instrumentByCodeMap);
            }

            return { instrumentByIdMap, instrumentByCodeMap };
        });

        const buildSyncRangeRates = (
            fromDate: string,
            toDate: string,
            instrumentMaps: {
                readonly instrumentByIdMap: Map<number, InstrumentEntityInterface>;
                readonly instrumentByCodeMap: Map<string, InstrumentEntityInterface>;
            },
            rateMaps: {
                readonly pairSeriesMap: ReturnType<typeof buildPairSeriesMap>;
                readonly earliestMap: Map<number, Map<number, number>>;
                readonly latestMap: Map<number, Map<number, number>>;
            }
        ): SyncRangeRatesInterface => {
            const { instrumentByIdMap, instrumentByCodeMap } = instrumentMaps;
            const { pairSeriesMap, earliestMap, latestMap } = rateMaps;
            const preloadedIdSet = new Set(instrumentByIdMap.keys());
            const euroId = instrumentByCodeMap.get(CurrencyEnum.EUR)?.id ?? null;
            const tetherId = instrumentByCodeMap.get(USDT_INSTRUMENT_CODE)?.id ?? null;
            const datedMemo = new Map<number, Map<number, Map<string, number | null>>>();
            const rateMemo = new Map<number, Map<number, Map<string, number | null>>>();

            const memoizePairDate = (
                memo: Map<number, Map<number, Map<string, number | null>>>,
                pair: { readonly sourceId: number; readonly targetId: number },
                rateDate: string,
                compute: () => number | null
            ) => {
                let byDate = getNested(memo, pair.sourceId, pair.targetId);

                if (!isDefined(byDate)) {
                    byDate = new Map<string, number | null>();
                    setNested(memo, pair.sourceId, pair.targetId, byDate);
                }

                if (byDate.has(rateDate)) {
                    return byDate.get(rateDate) ?? null;
                }

                const value = compute();

                byDate.set(rateDate, value);

                return value;
            };

            const findRateOnOrBefore = (sourceId: number, targetId: number, rateDate: string) => {
                const series = getNested(pairSeriesMap, sourceId, targetId);

                return isDefined(series) ? (series.rates[findLastIndexOnOrBefore(series.rateDates, rateDate)] ?? null) : null;
            };

            const resolveDirectOrInverseDated = (sourceId: number, targetId: number, rateDate: string) => {
                const direct = findRateOnOrBefore(sourceId, targetId, rateDate);

                if (isDefined(direct)) {
                    return direct;
                }

                const inverse = findRateOnOrBefore(targetId, sourceId, rateDate);

                return isDefined(inverse) ? 1 / inverse : null;
            };

            const resolveBridge = (sourceId: number, targetId: number, rateDate: string) => {
                if (!isDefined(euroId)) {
                    return null;
                }

                const sourceToEuro = sourceId === euroId ? 1 : findRateOnOrBefore(sourceId, euroId, rateDate);
                const targetToEuro = targetId === euroId ? 1 : findRateOnOrBefore(targetId, euroId, rateDate);

                return isDefined(sourceToEuro) && isDefined(targetToEuro) ? sourceToEuro / targetToEuro : null;
            };

            const datedRate = (sourceId: number, targetId: number, rateDate: string): number | null =>
                sourceId === targetId
                    ? 1
                    : memoizePairDate(datedMemo, { sourceId, targetId }, rateDate, () => {
                          const dateRate = resolveDirectOrInverseDated(sourceId, targetId, rateDate);

                          if (isDefined(dateRate)) {
                              return dateRate;
                          }

                          return isDefined(resolveDirectOrInverseMap(earliestMap, sourceId, targetId))
                              ? null
                              : resolveBridge(sourceId, targetId, rateDate);
                      });

            const resolveDirectHistorical = (sourceId: number, targetId: number, rateDate: string) =>
                datedRate(sourceId, targetId, rateDate) ??
                resolveDirectOrInverseMap(earliestMap, sourceId, targetId) ??
                resolveDirectOrInverseMap(latestMap, sourceId, targetId);

            const rate = (sourceId: number, targetId: number, rateDate: string): number | null =>
                sourceId === targetId
                    ? 1
                    : memoizePairDate(rateMemo, { sourceId, targetId }, rateDate, () => {
                          const quoteId = instrumentByIdMap.get(sourceId)?.quoteInstrumentId;

                          if (!isDefined(quoteId) || quoteId === sourceId) {
                              return resolveDirectHistorical(sourceId, targetId, rateDate);
                          }

                          const sourceToQuote = resolveDirectHistorical(sourceId, quoteId, rateDate);
                          const quoteToTarget = quoteId === targetId ? 1 : resolveDirectHistorical(quoteId, targetId, rateDate);

                          return isDefined(sourceToQuote) && isDefined(quoteToTarget) ? sourceToQuote * quoteToTarget : null;
                      });

            const buildDayVectors = (days: readonly string[]) => {
                const { length } = days;
                const onesVector = new Float64Array(length).fill(1);
                const onesMask = new Uint8Array(length).fill(1);
                const rawCache = new Map<number, Map<number, Float64Array | null>>();
                const datedCache = new Map<number, Map<number, { readonly values: Float64Array; readonly mask: Uint8Array }>>();
                const directCache = new Map<number, Map<number, Float64Array>>();
                const rateCache = new Map<number, Map<number, Float64Array>>();

                const getRaw = (sourceId: number, targetId: number) => {
                    const inner = rawCache.get(sourceId);

                    if (isDefined(inner) && inner.has(targetId)) {
                        return inner.get(targetId) ?? null;
                    }

                    const series = getNested(pairSeriesMap, sourceId, targetId);
                    const vector = isDefined(series) ? fillOnOrBefore(series, days) : null;

                    setNested(rawCache, sourceId, targetId, vector);

                    return vector;
                };

                const buildDatedEntry = (
                    direct: Float64Array | null,
                    inverse: Float64Array | null,
                    bridge: {
                        readonly sourceIsEuro: boolean;
                        readonly targetIsEuro: boolean;
                        readonly sourceToEuro: Float64Array | null;
                        readonly targetToEuro: Float64Array | null;
                    } | null
                ) => {
                    const values = new Float64Array(length);
                    const mask = new Uint8Array(length);

                    for (let index = 0; index < length; index += 1) {
                        let value = isDefined(direct) ? direct[index] : Number.NaN;

                        if (Number.isNaN(value) && isDefined(inverse)) {
                            const inverseValue = inverse[index];

                            if (!Number.isNaN(inverseValue)) {
                                value = 1 / inverseValue;
                            }
                        }

                        if (Number.isNaN(value) && isDefined(bridge)) {
                            const sourceValue = readLegValue(bridge.sourceIsEuro, bridge.sourceToEuro, index);
                            const targetValue = readLegValue(bridge.targetIsEuro, bridge.targetToEuro, index);

                            if (!Number.isNaN(sourceValue) && !Number.isNaN(targetValue)) {
                                value = sourceValue / targetValue;
                            }
                        }

                        values[index] = value;

                        if (!Number.isNaN(value)) {
                            mask[index] = 1;
                        }
                    }

                    return { values, mask };
                };

                const resolveBridgeVectors = (sourceId: number, targetId: number) => {
                    if (!isDefined(euroId) || isDefined(resolveDirectOrInverseMap(earliestMap, sourceId, targetId))) {
                        return null;
                    }

                    const sourceIsEuro = sourceId === euroId;
                    const targetIsEuro = targetId === euroId;
                    const sourceToEuro = sourceIsEuro ? null : getRaw(sourceId, euroId);
                    const targetToEuro = targetIsEuro ? null : getRaw(targetId, euroId);

                    return (sourceIsEuro || isDefined(sourceToEuro)) && (targetIsEuro || isDefined(targetToEuro))
                        ? { sourceIsEuro, targetIsEuro, sourceToEuro, targetToEuro }
                        : null;
                };

                const getDated = (sourceId: number, targetId: number) => {
                    if (sourceId === targetId) {
                        return { values: onesVector, mask: onesMask };
                    }

                    const cached = getNested(datedCache, sourceId, targetId);

                    if (isDefined(cached)) {
                        return cached;
                    }

                    const entry = buildDatedEntry(
                        getRaw(sourceId, targetId),
                        getRaw(targetId, sourceId),
                        resolveBridgeVectors(sourceId, targetId)
                    );

                    setNested(datedCache, sourceId, targetId, entry);

                    return entry;
                };

                const getDirectHistorical = (sourceId: number, targetId: number) => {
                    if (sourceId === targetId) {
                        return onesVector;
                    }

                    const cached = getNested(directCache, sourceId, targetId);

                    if (isDefined(cached)) {
                        return cached;
                    }

                    const dated = getDated(sourceId, targetId);
                    const fallbackValue =
                        resolveDirectOrInverseMap(earliestMap, sourceId, targetId) ??
                        resolveDirectOrInverseMap(latestMap, sourceId, targetId) ??
                        Number.NaN;
                    const values = new Float64Array(length);

                    for (let index = 0; index < length; index += 1) {
                        values[index] = dated.mask[index] === 1 ? dated.values[index] : fallbackValue;
                    }

                    setNested(directCache, sourceId, targetId, values);

                    return values;
                };

                const getRate = (sourceId: number, targetId: number) => {
                    if (sourceId === targetId) {
                        return onesVector;
                    }

                    const cached = getNested(rateCache, sourceId, targetId);

                    if (isDefined(cached)) {
                        return cached;
                    }

                    const quoteId = instrumentByIdMap.get(sourceId)?.quoteInstrumentId;
                    let values: Float64Array;

                    if (!isDefined(quoteId) || quoteId === sourceId) {
                        values = getDirectHistorical(sourceId, targetId);
                    } else if (quoteId === targetId) {
                        values = getDirectHistorical(sourceId, quoteId);
                    } else {
                        const sourceToQuote = getDirectHistorical(sourceId, quoteId);
                        const quoteToTarget = getDirectHistorical(quoteId, targetId);

                        values = new Float64Array(length);

                        for (let index = 0; index < length; index += 1) {
                            values[index] = sourceToQuote[index] * quoteToTarget[index];
                        }
                    }

                    setNested(rateCache, sourceId, targetId, values);

                    return values;
                };

                return { getRate, getDatedMask: (sourceId: number, targetId: number) => getDated(sourceId, targetId).mask };
            };

            const vectorCaches = new WeakMap<readonly string[], ReturnType<typeof buildDayVectors>>();
            const getDayVectors = (days: readonly string[]) => {
                let entry = vectorCaches.get(days);

                if (!isDefined(entry)) {
                    entry = buildDayVectors(days);
                    vectorCaches.set(days, entry);
                }

                return entry;
            };
            const resolveRates = (sourceId: number, targetId: number, days: readonly string[]) =>
                getDayVectors(days).getRate(sourceId, targetId);
            const resolveDatedMask = (sourceId: number, targetId: number, days: readonly string[]) =>
                getDayVectors(days).getDatedMask(sourceId, targetId);

            const usdtBridgedRate = (instrumentId: number, baseInstrumentId: number, rateDate: string): number | null => {
                const series = isDefined(tetherId) && tetherId !== instrumentId ? getNested(pairSeriesMap, instrumentId, tetherId) : null;

                if (!isDefined(series) || !isDefined(tetherId)) {
                    return null;
                }

                const index = findLastIndexOnOrBefore(series.rateDates, rateDate);
                const entryRate = series.rates[index];
                const entryEpoch = series.epochDays[index];

                if (!isDefined(entryRate) || !isDefined(entryEpoch) || dayToEpochDay(rateDate) - entryEpoch > CRYPTO_PRICE_CARRY_DAYS) {
                    return null;
                }

                const tetherToBase = tetherId === baseInstrumentId ? 1 : rate(tetherId, baseInstrumentId, rateDate);

                return isDefined(tetherToBase) ? entryRate * tetherToBase : null;
            };

            const resolveUsdtBridgedRates = (
                instrumentId: number,
                baseInstrumentId: number,
                days: readonly string[],
                startEpochDay: number
            ): Float64Array => {
                const { length } = days;
                const values = new Float64Array(length).fill(Number.NaN);
                const series = isDefined(tetherId) && tetherId !== instrumentId ? getNested(pairSeriesMap, instrumentId, tetherId) : null;

                if (length === 0 || !isDefined(series) || !isDefined(tetherId)) {
                    return values;
                }

                const tetherToBase = tetherId === baseInstrumentId ? null : resolveRates(tetherId, baseInstrumentId, days);
                const { rateDates, epochDays, rates } = series;

                scanRateDates(rateDates, days, (index, cursor) => {
                    const entryRate = rates[cursor];
                    const entryEpoch = epochDays[cursor];

                    if (
                        cursor >= 0 &&
                        isDefined(entryRate) &&
                        isDefined(entryEpoch) &&
                        startEpochDay + index - entryEpoch <= CRYPTO_PRICE_CARRY_DAYS
                    ) {
                        values[index] = isDefined(tetherToBase) ? entryRate * tetherToBase[index] : entryRate;
                    }
                });

                return values;
            };

            const rateDayOnOrBefore = (sourceId: number, targetId: number, rateDate: string): string | null => {
                const series = getNested(pairSeriesMap, sourceId, targetId);

                return isDefined(series) ? (series.rateDates[findLastIndexOnOrBefore(series.rateDates, rateDate)] ?? null) : null;
            };

            return {
                fromDate,
                toDate,
                isPreloaded: instrumentId => preloadedIdSet.has(instrumentId),
                instrumentById: id => instrumentByIdMap.get(id),
                instrumentByCode: code => instrumentByCodeMap.get(code),
                rate,
                datedRate,
                usdtBridgedRate,
                rateDayOnOrBefore,
                resolveRates,
                resolveDatedMask,
                resolveUsdtBridgedRates
            };
        };

        return {
            load: Effect.fn('RangeRatesService.load')(function* (fromDate: string, toDate: string, instrumentIds: readonly number[]) {
                const instrumentMaps = yield* loadInstruments(instrumentIds);
                const allIds = [...instrumentMaps.instrumentByIdMap.keys()];
                const tetherId = instrumentMaps.instrumentByCodeMap.get(USDT_INSTRUMENT_CODE)?.id ?? null;
                const [inRangeRows, beforeRows, earliestRows, latestRows] = yield* Effect.all(
                    [
                        historicalExchangeRateRepository.findInDateRangeByInstrumentIds(allIds, fromDate, toDate),
                        historicalExchangeRateRepository.findLatestBeforeByInstrumentIds(allIds, fromDate),
                        historicalExchangeRateRepository.findEarliestByInstrumentIds(allIds),
                        exchangeRateRepository.findByInstrumentIds(allIds)
                    ],
                    { concurrency: 'unbounded' }
                );

                return buildSyncRangeRates(fromDate, toDate, instrumentMaps, {
                    pairSeriesMap: buildPairSeriesMap(beforeRows, inRangeRows, tetherId),
                    earliestMap: buildPairNumberMap(earliestRows, row => [row.sourceInstrumentId, row.targetInstrumentId, row.rate]),
                    latestMap: buildPairNumberMap(latestRows, row => [row.baseInstrumentId, row.quoteInstrumentId, row.rate])
                });
            })
        };
    })
}) {
    static readonly layer = Layer.effect(RangeRatesService, RangeRatesService.make).pipe(
        Layer.provide([HistoricalExchangeRateRepository.layer, ExchangeRateRepository.layer, InstrumentRepository.layer])
    );
}
