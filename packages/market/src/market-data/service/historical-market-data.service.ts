import {
    Db,
    DbError,
    InstrumentMarketDataJobStatusEnum,
    InstrumentMarketEventTypeEnum,
    InstrumentPriceProviderEnum,
    InstrumentRepository,
    InstrumentTypeEnum,
    TransactionEntryBaseValuationRepository
} from '@budgie/contracts';
import { addDays } from 'date-fns/addDays';
import { format } from 'date-fns/format';
import { parseISO } from 'date-fns/parseISO';
import * as Cause from 'effect/Cause';
import * as Context from 'effect/Context';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Schema from 'effect/Schema';

import { getErrorMessage, isDefined, isEmptyArray, isNotEmptyArray, isPositiveNumber } from '@rnw-community/shared';

import { USDT_INSTRUMENT_CODE } from '../../@generic/constant/usdt-instrument-code.constant';
import { fetchJson } from '../../@generic/utils/fetch-json.util';
import { formatUtcDay } from '../../@generic/utils/format-utc-day.util';
import { ExchangeRatesService } from '../../exchange-rate/service/exchange-rates.service';
import { HistoricalExchangeRateRepository } from '../../historical-exchange-rate/repository/historical-exchange-rate.repository';
import { EntryBaseValuationService } from '../../valuation/service/entry-base-valuation.service';
import { MarketPricedRevaluationService } from '../../valuation/service/market-priced-revaluation.service';
import { MARKET_DATA_JOB_MAX_ATTEMPTS, MARKET_DATA_JOB_STALE_LOCK_MS } from '../constant/market-data-job-retry.constant';
import { InstrumentDailyMarketPriceRepository } from '../repository/instrument-daily-market-price.repository';
import { InstrumentMarketDataJobRepository } from '../repository/instrument-market-data-job.repository';
import { InstrumentMarketEventRepository } from '../repository/instrument-market-event.repository';
import { buildHistoricalRateInputs } from '../utils/build-historical-rate-inputs.util';

import { FiatHistoryService } from './fiat-history.service';
import { InzhurPriceService } from './inzhur-price.service';
import { KlinesHistoryService } from './klines-history.service';
import { YahooMarketDataService } from './yahoo-market-data.service';

import type { MarketDataJobInputsInterface } from '../interface/market-data-job-inputs.interface';
import type { MarketDataJobResultInterface } from '../interface/market-data-job-result.interface';
import type {
    AccountEntityInterface,
    InstrumentDailyMarketPriceCreateEntityInterface,
    InstrumentEntityInterface,
    InstrumentMarketDataJobEntityInterface,
    InstrumentMarketEventCreateEntityInterface
} from '@budgie/contracts';

export class HistoricalMarketDataService extends Context.Service<HistoricalMarketDataService>()(
    '@budgie/market/HistoricalMarketDataService',
    {
        make: Effect.gen(function* () {
            const historicalExchangeRateRepository = yield* HistoricalExchangeRateRepository;
            const instrumentDailyMarketPriceRepository = yield* InstrumentDailyMarketPriceRepository;
            const instrumentMarketDataJobRepository = yield* InstrumentMarketDataJobRepository;
            const instrumentRepository = yield* InstrumentRepository;
            const exchangeRatesService = yield* ExchangeRatesService;
            const transactionEntryBaseValuationRepository = yield* TransactionEntryBaseValuationRepository;
            const entryBaseValuationService = yield* EntryBaseValuationService;
            const inzhurPriceService = yield* InzhurPriceService;
            const marketPricedRevaluationService = yield* MarketPricedRevaluationService;
            const klinesHistoryService = yield* KlinesHistoryService;
            const yahooMarketDataService = yield* YahooMarketDataService;
            const fiatHistoryService = yield* FiatHistoryService;
            const instrumentMarketEventRepository = yield* InstrumentMarketEventRepository;
            const dataWindowDays = 365;
            const coinGeckoCoinsApiUrl = 'https://api.coingecko.com/api/v3/coins';
            const fetchTimeoutMs = 10_000;
            const maxAttempts = MARKET_DATA_JOB_MAX_ATTEMPTS;
            const inzhurSource = 'inzhur.reit';
            const rateDateFormat = 'yyyy-MM-dd';
            const staleLockMs = MARKET_DATA_JOB_STALE_LOCK_MS;
            const coinGeckoTimedValueSchema = Schema.Tuple([Schema.Finite, Schema.Finite]);
            const coinGeckoMarketChartResponseSchema = Schema.Struct({
                prices: Schema.Array(coinGeckoTimedValueSchema),
                market_caps: Schema.Array(coinGeckoTimedValueSchema),
                total_volumes: Schema.Array(coinGeckoTimedValueSchema)
            });

            const getStaleLockedBefore = Effect.map(DateTime.now, now => DateTime.toDateUtc(DateTime.subtractDuration(now, staleLockMs)));

            const hasOpenJob = (instrumentId: number, quoteInstrumentId: number) =>
                Effect.flatMap(getStaleLockedBefore, staleLockedBefore =>
                    instrumentMarketDataJobRepository.hasOpen(instrumentId, quoteInstrumentId, maxAttempts, staleLockedBefore)
                );

            const isPricedInstrument = (instrument: InstrumentEntityInterface | undefined): boolean =>
                isDefined(instrument) && isDefined(instrument.priceProvider) && isDefined(instrument.providerInstrumentId);

            const isCoinGeckoCrypto = (instrument: InstrumentEntityInterface | undefined): boolean =>
                isPricedInstrument(instrument) &&
                instrument?.type === InstrumentTypeEnum.CRYPTO &&
                instrument.priceProvider === InstrumentPriceProviderEnum.COINGECKO;

            const buildTimedValueMap = (values: ReadonlyArray<readonly [number, number]>): Map<string, number> =>
                values.reduce(
                    (valueByDay, [timestamp, value]) =>
                        valueByDay.has(formatUtcDay(new Date(timestamp)))
                            ? valueByDay
                            : valueByDay.set(formatUtcDay(new Date(timestamp)), value),
                    new Map<string, number>()
                );

            const getToday = Effect.map(DateTime.nowAsDate, formatUtcDay);

            const NO_JOB_INPUTS: MarketDataJobInputsInterface = { inputs: [], refetches: [] };

            const shiftDay = (day: string, days: number) => format(addDays(parseISO(day), days), rateDateFormat);

            const toEpochSeconds = (day: string) => Math.floor(DateTime.toEpochMillis(DateTime.makeUnsafe(day)) / 1000);

            const buildYahooHistoryInputs = Effect.fnUntraced(function* (
                instrumentId: number,
                quoteInstrumentId: number,
                oldestEntryDate: string | null
            ) {
                const earliestPrice = yield* instrumentDailyMarketPriceRepository.findEarliest(instrumentId, quoteInstrumentId);
                const missingAdjusted = yield* instrumentDailyMarketPriceRepository.findMissingAdjustedPriceRange(
                    instrumentId,
                    quoteInstrumentId
                );
                const backfillToDate = isDefined(earliestPrice) ? shiftDay(earliestPrice.priceDate, -1) : null;
                const isBackfillNeeded =
                    isDefined(oldestEntryDate) &&
                    isDefined(backfillToDate) &&
                    oldestEntryDate <= backfillToDate &&
                    !(yield* instrumentMarketDataJobRepository.hasCompletedCovering(
                        instrumentId,
                        quoteInstrumentId,
                        oldestEntryDate,
                        backfillToDate
                    ));
                const isAdjustedRefreshNeeded =
                    isDefined(missingAdjusted.fromDate) &&
                    isDefined(missingAdjusted.toDate) &&
                    !(yield* instrumentMarketDataJobRepository.hasCompletedRefetchCovering(
                        instrumentId,
                        quoteInstrumentId,
                        missingAdjusted.fromDate,
                        missingAdjusted.toDate
                    ));

                const historyInputs: MarketDataJobInputsInterface = {
                    inputs:
                        isBackfillNeeded && isDefined(backfillToDate)
                            ? [{ instrumentId, quoteInstrumentId, fromDate: oldestEntryDate, toDate: backfillToDate, priority: 10 }]
                            : [],
                    refetches:
                        isAdjustedRefreshNeeded && isDefined(missingAdjusted.fromDate) && isDefined(missingAdjusted.toDate)
                            ? [
                                  {
                                      instrumentId,
                                      quoteInstrumentId,
                                      fromDate: missingAdjusted.fromDate,
                                      toDate: missingAdjusted.toDate,
                                      priority: 10
                                  }
                              ]
                            : []
                };

                return historyInputs;
            });

            const buildAccountJobInputs = Effect.fn('HistoricalMarketDataService.buildAccountJobInputs')(function* (
                instrument: InstrumentEntityInterface,
                quoteInstrumentId: number
            ) {
                if (yield* hasOpenJob(instrument.id, quoteInstrumentId)) {
                    return NO_JOB_INPUTS;
                }

                const toDate = yield* getToday;
                const windowDate = shiftDay(toDate, 1 - dataWindowDays);
                const isYahoo = instrument.priceProvider === InstrumentPriceProviderEnum.YAHOO;
                const latestPrice = yield* instrumentDailyMarketPriceRepository.findLatest(instrument.id, quoteInstrumentId);
                const oldestEntryDate = isYahoo
                    ? yield* transactionEntryBaseValuationRepository.findOldestEntryDate([instrument.id])
                    : null;
                const firstFromDate = isDefined(oldestEntryDate) && oldestEntryDate < windowDate ? oldestEntryDate : windowDate;
                const fromDate = isDefined(latestPrice) ? shiftDay(latestPrice.priceDate, 1) : firstFromDate;
                const historyInputs = isYahoo
                    ? yield* buildYahooHistoryInputs(instrument.id, quoteInstrumentId, oldestEntryDate)
                    : NO_JOB_INPUTS;
                const forwardInputs =
                    fromDate <= toDate ? [{ instrumentId: instrument.id, quoteInstrumentId, fromDate, toDate, priority: 10 }] : [];

                const jobInputs: MarketDataJobInputsInterface = {
                    inputs: [...forwardInputs, ...historyInputs.inputs],
                    refetches: historyInputs.refetches
                };

                return jobInputs;
            });

            const fetchHistoricalPrices = Effect.fn('HistoricalMarketDataService.fetchHistoricalPrices')(function* (
                instrument: InstrumentEntityInterface,
                job: InstrumentMarketDataJobEntityInterface
            ) {
                if (!isDefined(instrument.providerInstrumentId)) {
                    return [];
                }

                const quoteCode = (yield* instrumentRepository.findById(job.quoteInstrumentId))?.code.toLowerCase() ?? 'usd';
                const today = yield* getToday;
                const windowDate = shiftDay(today, 1 - dataWindowDays);
                const fromDate = job.fromDate > windowDate ? job.fromDate : windowDate;

                if (fromDate > job.toDate) {
                    return [];
                }

                const data = yield* fetchJson(
                    `${coinGeckoCoinsApiUrl}/${encodeURIComponent(instrument.providerInstrumentId)}/market_chart/range`,
                    coinGeckoMarketChartResponseSchema,
                    fetchTimeoutMs,
                    {
                        vs_currency: quoteCode,
                        from: toEpochSeconds(fromDate),
                        to: toEpochSeconds(job.toDate)
                    }
                );

                if (!isNotEmptyArray(data.prices)) {
                    return yield* Effect.die(new Error('Market data prices missing'));
                }

                const marketCapByDate = buildTimedValueMap(data.market_caps);
                const volumeByDate = buildTimedValueMap(data.total_volumes);

                const priceByDate = buildTimedValueMap(data.prices);

                return [...priceByDate].flatMap(([priceDate, price]): InstrumentDailyMarketPriceCreateEntityInterface[] =>
                    isPositiveNumber(price)
                        ? [
                              {
                                  instrumentId: job.instrumentId,
                                  quoteInstrumentId: job.quoteInstrumentId,
                                  priceDate,
                                  price,
                                  marketCap: marketCapByDate.get(priceDate) ?? null,
                                  volume: volumeByDate.get(priceDate) ?? null,
                                  source: 'coingecko.com'
                              }
                          ]
                        : []
                );
            });

            const fetchInzhurPrices = Effect.fn('HistoricalMarketDataService.fetchInzhurPrices')(function* (
                instrument: InstrumentEntityInterface,
                job: InstrumentMarketDataJobEntityInterface
            ) {
                const fundPrices = yield* inzhurPriceService.fetchPrices;
                const fundPrice = fundPrices.find(({ fundName }) => fundName.toLowerCase() === instrument.name.toLowerCase());

                if (!isDefined(fundPrice)) {
                    return [];
                }

                const sampledAt = yield* DateTime.nowAsDate;
                const price: InstrumentDailyMarketPriceCreateEntityInterface = {
                    instrumentId: job.instrumentId,
                    quoteInstrumentId: job.quoteInstrumentId,
                    priceDate: format(sampledAt, rateDateFormat),
                    price: fundPrice.price,
                    marketCap: null,
                    volume: null,
                    source: inzhurSource
                };

                return [price];
            });

            const fetchPrices = (instrument: InstrumentEntityInterface, job: InstrumentMarketDataJobEntityInterface) => {
                if (instrument.priceProvider === InstrumentPriceProviderEnum.INZHUR) {
                    return Effect.map(fetchInzhurPrices(instrument, job), prices => ({ prices, events: [] }));
                }

                return instrument.priceProvider === InstrumentPriceProviderEnum.YAHOO
                    ? yahooMarketDataService.fetchDailyPrices(instrument, job)
                    : Effect.map(fetchHistoricalPrices(instrument, job), prices => ({ prices, events: [] }));
            };

            const revalueEntriesAround = Effect.fn('HistoricalMarketDataService.revalueEntriesAround')(function* (
                job: InstrumentMarketDataJobEntityInterface,
                writeRates: Effect.Effect<void, DbError, Db>
            ) {
                const baseInstrument = yield* exchangeRatesService.getBaseInstrument();

                if (!isDefined(baseInstrument)) {
                    return yield* writeRates;
                }

                const instrument = yield* instrumentRepository.findById(job.instrumentId);
                const buckets = (yield* transactionEntryBaseValuationRepository.findBaseValuationBucketsInRange(
                    baseInstrument.id,
                    job.fromDate,
                    job.toDate
                )).filter(
                    bucket =>
                        bucket.sourceInstrumentId !== baseInstrument.id &&
                        (instrument?.type === InstrumentTypeEnum.FIAT || bucket.sourceInstrumentId === job.instrumentId)
                );
                const resolveBucketRates = Effect.forEach(buckets, bucket =>
                    entryBaseValuationService.resolveHistoricalBaseExchangeRateForDay(
                        bucket.sourceInstrumentId,
                        baseInstrument.id,
                        bucket.rateDate
                    )
                );
                const previousRates = yield* resolveBucketRates;

                yield* writeRates;

                const nextRates = yield* resolveBucketRates;

                yield* Effect.forEach(
                    buckets,
                    (bucket, index) => {
                        const previousBaseExchangeRate = previousRates[index];
                        const baseExchangeRate = nextRates[index];

                        return isDefined(previousBaseExchangeRate) &&
                            isDefined(baseExchangeRate) &&
                            previousBaseExchangeRate !== baseExchangeRate
                            ? transactionEntryBaseValuationRepository.revalueBaseValuationBucket({
                                  rateDate: bucket.rateDate,
                                  sourceInstrumentId: bucket.sourceInstrumentId,
                                  baseInstrumentId: baseInstrument.id,
                                  previousBaseExchangeRate,
                                  baseExchangeRate
                              })
                            : Effect.void;
                    },
                    { discard: true }
                );
                yield* transactionEntryBaseValuationRepository.rebaseSecurityTradeCosts(baseInstrument.id);
            });

            const rescaleMissingPreSplitPrices = Effect.fnUntraced(function* (
                job: InstrumentMarketDataJobEntityInterface,
                prices: readonly InstrumentDailyMarketPriceCreateEntityInterface[],
                splitDay: string
            ) {
                const fetchedPriceByDay = new Map(prices.map(({ price, priceDate }) => [priceDate, price]));
                const storedPrices = yield* instrumentDailyMarketPriceRepository.findInDateRange(
                    job.instrumentId,
                    job.quoteInstrumentId,
                    job.fromDate,
                    job.toDate
                );
                const scales = storedPrices.flatMap(({ price, priceDate }) => {
                    const fetchedPrice = fetchedPriceByDay.get(priceDate);

                    return isDefined(fetchedPrice) && priceDate < splitDay ? [{ priceDate, scale: fetchedPrice / price }] : [];
                });

                return storedPrices
                    .filter(({ priceDate }) => priceDate < splitDay && !fetchedPriceByDay.has(priceDate))
                    .map(({ adjustedPrice, instrumentId, marketCap, price, priceDate, quoteInstrumentId, source, volume }) => {
                        const { scale } = scales.findLast(neighbour => neighbour.priceDate < priceDate) ?? scales.at(0) ?? { scale: 1 };

                        return {
                            instrumentId,
                            quoteInstrumentId,
                            priceDate,
                            price: price * scale,
                            adjustedPrice: isDefined(adjustedPrice) ? adjustedPrice * scale : null,
                            marketCap,
                            volume,
                            source
                        };
                    });
            });

            const storeEvents = Effect.fnUntraced(function* (
                job: InstrumentMarketDataJobEntityInterface,
                events: readonly InstrumentMarketEventCreateEntityInterface[],
                earliestPriceDate: string | null
            ) {
                const inserted = yield* instrumentMarketEventRepository.insertMissing(events);
                const today = yield* getToday;
                const isStoredRangeCovered = isDefined(earliestPriceDate) && job.fromDate <= earliestPriceDate && job.toDate >= today;
                const isRefetchNeeded =
                    !isStoredRangeCovered &&
                    inserted.some(
                        event =>
                            event.type === InstrumentMarketEventTypeEnum.SPLIT &&
                            isDefined(earliestPriceDate) &&
                            event.eventDate > earliestPriceDate
                    );

                yield* instrumentMarketDataJobRepository.enqueueRefetches(
                    isRefetchNeeded && isDefined(earliestPriceDate)
                        ? [
                              {
                                  instrumentId: job.instrumentId,
                                  quoteInstrumentId: job.quoteInstrumentId,
                                  fromDate: earliestPriceDate,
                                  toDate: today,
                                  priority: 10
                              }
                          ]
                        : []
                );
            });

            const enqueueAccounts = Effect.fn('HistoricalMarketDataService.enqueueAccounts')(function* (
                accounts: AccountEntityInterface[]
            ) {
                const baseInstrument = yield* exchangeRatesService.getBaseInstrument();

                if (!isDefined(baseInstrument)) {
                    return;
                }

                const instruments = yield* instrumentRepository.getAll;
                const instrumentById = new Map(instruments.map(instrument => [instrument.id, instrument]));
                const heldInstrumentIds = [...new Set(accounts.map(account => account.instrumentId))];
                const jobInputs = yield* Effect.forEach(
                    heldInstrumentIds
                        .map(instrumentId => instrumentById.get(instrumentId))
                        .filter(isDefined)
                        .filter(isPricedInstrument),
                    instrument => buildAccountJobInputs(instrument, instrument.quoteInstrumentId ?? baseInstrument.id),
                    { concurrency: 'unbounded' }
                );
                const cryptoInstrumentIds = heldInstrumentIds.filter(instrumentId => isCoinGeckoCrypto(instrumentById.get(instrumentId)));
                const tether = yield* klinesHistoryService.findUsdtInstrument;
                const unsupportedKlinesIds = new Set(
                    isDefined(tether) ? yield* instrumentMarketDataJobRepository.findUnsupportedInstrumentIds(tether.id) : []
                );
                const klinesInputs = isDefined(tether)
                    ? yield* Effect.forEach(
                          cryptoInstrumentIds.filter(instrumentId => instrumentId !== tether.id && !unsupportedKlinesIds.has(instrumentId)),
                          instrumentId =>
                              Effect.flatMap(hasOpenJob(instrumentId, tether.id), isOpen =>
                                  isOpen
                                      ? Effect.succeed(null)
                                      : klinesHistoryService.buildJobInput(instrumentId, baseInstrument.id, tether.id)
                              )
                      )
                    : [];

                const fiatInputs = yield* fiatHistoryService.buildJobInputs(instrumentById);

                yield* instrumentMarketDataJobRepository.enqueueMany([
                    ...jobInputs.flatMap(jobInput => jobInput.inputs),
                    ...klinesInputs.filter(isDefined),
                    ...fiatInputs
                ]);
                yield* instrumentMarketDataJobRepository.enqueueRefetches(jobInputs.flatMap(jobInput => jobInput.refetches));
            });

            return {
                enqueueAccounts,
                claimNextJob: Effect.flatMap(getStaleLockedBefore, staleLockedBefore =>
                    instrumentMarketDataJobRepository.claimNext(maxAttempts, staleLockedBefore)
                ),
                fetchJobData: Effect.fn('HistoricalMarketDataService.fetchJobData')(function* (
                    job: InstrumentMarketDataJobEntityInterface
                ) {
                    const instrument = yield* instrumentRepository.findById(job.instrumentId);

                    if (!isDefined(instrument)) {
                        return yield* Effect.die(new Error('Instrument not found'));
                    }

                    if (instrument.type === InstrumentTypeEnum.FIAT) {
                        return yield* fiatHistoryService.fetchJobData(job);
                    }

                    const quoteInstrument = yield* instrumentRepository.findById(job.quoteInstrumentId);

                    if (instrument.type === InstrumentTypeEnum.CRYPTO && quoteInstrument?.code === USDT_INSTRUMENT_CODE) {
                        return yield* klinesHistoryService.fetchJobData(instrument, job);
                    }

                    const { prices, events } = yield* fetchPrices(instrument, job);

                    return {
                        prices,
                        rates: buildHistoricalRateInputs(prices),
                        unsupportedInstruments: [],
                        events
                    } satisfies MarketDataJobResultInterface;
                }),
                storeJobData: Effect.fn('HistoricalMarketDataService.storeJobData')(function* (
                    job: InstrumentMarketDataJobEntityInterface,
                    result: MarketDataJobResultInterface
                ) {
                    const instrument = yield* instrumentRepository.findById(job.instrumentId);
                    const earliestPriceDate = yield* instrumentDailyMarketPriceRepository.findEarliestPriceDate(job.instrumentId);
                    const isFirstPriceBatch = !isDefined(earliestPriceDate) || earliestPriceDate >= job.fromDate;
                    const storedSplits = yield* instrumentMarketEventRepository.findSplits([job.instrumentId]);
                    const latestSplitDay = [
                        ...storedSplits.map(split => split.eventDate),
                        ...(result.events ?? [])
                            .filter(event => event.type === InstrumentMarketEventTypeEnum.SPLIT)
                            .map(event => event.eventDate)
                    ]
                        .filter(splitDay => splitDay > job.fromDate)
                        .sort()
                        .at(-1);
                    const rescaledPrices = isDefined(latestSplitDay)
                        ? yield* rescaleMissingPreSplitPrices(job, result.prices, latestSplitDay)
                        : [];
                    const writeRates = historicalExchangeRateRepository.bulkUpsert([
                        ...result.rates,
                        ...buildHistoricalRateInputs(rescaledPrices)
                    ]);
                    const revaluedJob = isDefined(latestSplitDay) ? { ...job, fromDate: latestSplitDay } : job;
                    const isRevaluedRangeEmpty = revaluedJob.fromDate > job.toDate;
                    const isJobUnsupported = result.unsupportedInstruments.some(unsupported => unsupported.id === job.instrumentId);
                    const isRepairNeeded =
                        !job.isRefetch &&
                        !isRevaluedRangeEmpty &&
                        !isJobUnsupported &&
                        isDefined(instrument) &&
                        instrument.type !== InstrumentTypeEnum.FIAT &&
                        isNotEmptyArray(result.prices);
                    const markFetched =
                        job.isRefetch && isEmptyArray(result.prices)
                            ? instrumentMarketDataJobRepository.markFailed(job, 'The refetch returned no prices')
                            : instrumentMarketDataJobRepository.markCompleted(job);
                    const markJob = isJobUnsupported ? instrumentMarketDataJobRepository.markUnsupported(job) : markFetched;
                    const writeData = Effect.all(
                        [
                            instrumentDailyMarketPriceRepository.bulkUpsert([...result.prices, ...rescaledPrices]),
                            job.isRefetch || isRevaluedRangeEmpty ? writeRates : revalueEntriesAround(revaluedJob, writeRates),
                            storeEvents(job, result.events ?? [], earliestPriceDate),
                            instrumentMarketDataJobRepository.enqueueMany(
                                result.unsupportedInstruments
                                    .filter(unsupported => unsupported.id !== job.instrumentId)
                                    .map(unsupported => ({
                                        instrumentId: unsupported.id,
                                        quoteInstrumentId: job.quoteInstrumentId,
                                        fromDate: job.fromDate,
                                        toDate: job.toDate,
                                        status: InstrumentMarketDataJobStatusEnum.UNSUPPORTED
                                    }))
                            )
                        ],
                        { discard: true }
                    );

                    const isWritten = yield* Db.transaction(
                        Effect.flatMap(instrumentMarketDataJobRepository.isClaimOwner(job), isClaimOwner =>
                            isClaimOwner
                                ? Effect.as(isRepairNeeded ? writeData : Effect.andThen(writeData, markJob), true)
                                : Effect.succeed(false)
                        )
                    );

                    if (isWritten && isRepairNeeded) {
                        yield* marketPricedRevaluationService.repairAfterPriceJob(
                            revaluedJob,
                            instrument.type,
                            isFirstPriceBatch && !isDefined(latestSplitDay)
                        );
                        yield* markJob;
                    }
                }),
                failJob: (job: InstrumentMarketDataJobEntityInterface, cause: Cause.Cause<unknown>) =>
                    instrumentMarketDataJobRepository.markFailed(job, cause.pipe(Cause.squash, getErrorMessage))
            };
        })
    }
) {
    static readonly layer = Layer.effect(HistoricalMarketDataService, HistoricalMarketDataService.make).pipe(
        Layer.provide([
            HistoricalExchangeRateRepository.layer,
            InstrumentDailyMarketPriceRepository.layer,
            InstrumentMarketDataJobRepository.layer,
            InstrumentRepository.layer,
            ExchangeRatesService.layer,
            TransactionEntryBaseValuationRepository.layer,
            EntryBaseValuationService.layer,
            InzhurPriceService.layer,
            MarketPricedRevaluationService.layer,
            KlinesHistoryService.layer,
            YahooMarketDataService.layer,
            FiatHistoryService.layer,
            InstrumentMarketEventRepository.layer
        ])
    );
}
