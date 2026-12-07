import {
    Db,
    InstrumentMarketEventTypeEnum,
    InstrumentPriceProviderEnum,
    InstrumentRepository,
    InstrumentTypeEnum,
    TransactionEntryBaseValuationRepository
} from '@budgie/contracts';
import { addDays } from 'date-fns/addDays';
import { format } from 'date-fns/format';
import { parseISO } from 'date-fns/parseISO';
import { subDays } from 'date-fns/subDays';
import * as Context from 'effect/Context';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as HttpClient from 'effect/http/HttpClient';
import * as HttpClientResponse from 'effect/http/HttpClientResponse';
import * as Layer from 'effect/Layer';
import * as Schedule from 'effect/Schedule';
import * as Schema from 'effect/Schema';

import { isDefined, isPositiveNumber } from '@rnw-community/shared';

import { ExchangeRateRepository } from '../../exchange-rate/repository/exchange-rate.repository';
import { InstrumentDailyMarketPriceRepository } from '../repository/instrument-daily-market-price.repository';
import { InstrumentMarketDataJobRepository } from '../repository/instrument-market-data-job.repository';
import { InstrumentMarketEventRepository } from '../repository/instrument-market-event.repository';

import type { YahooListingInterface } from '../interface/yahoo-listing.interface';
import type {
    InstrumentDailyMarketPriceCreateEntityInterface,
    InstrumentEntityInterface,
    InstrumentMarketDataJobCreateEntityInterface,
    InstrumentMarketDataJobEntityInterface,
    InstrumentMarketEventCreateEntityInterface
} from '@budgie/contracts';

export class YahooMarketDataService extends Context.Service<YahooMarketDataService>()('@budgie/market/YahooMarketDataService', {
    make: Effect.gen(function* () {
        const instrumentRepository = yield* InstrumentRepository;
        const exchangeRateRepository = yield* ExchangeRateRepository;
        const instrumentDailyMarketPriceRepository = yield* InstrumentDailyMarketPriceRepository;
        const instrumentMarketDataJobRepository = yield* InstrumentMarketDataJobRepository;
        const instrumentMarketEventRepository = yield* InstrumentMarketEventRepository;
        const transactionEntryBaseValuationRepository = yield* TransactionEntryBaseValuationRepository;
        const DAY_FORMAT = 'yyyy-MM-dd';
        const JOB_PRIORITY = 10;
        const client = (yield* HttpClient.HttpClient).pipe(
            HttpClient.filterStatus(status => status === 404 || (status >= 200 && status < 300))
        );
        const listingSchema = Schema.Struct({
            symbol: Schema.String,
            quoteType: Schema.String,
            shortname: Schema.optionalKey(Schema.String),
            longname: Schema.optionalKey(Schema.String),
            exchDisp: Schema.optionalKey(Schema.String)
        });
        const priceListSchema = Schema.Finite.pipe(Schema.NullOr, Schema.Array);
        const chartSchema = Schema.Struct({
            chart: Schema.Struct({
                result: Schema.Struct({
                    meta: Schema.Struct({ currency: Schema.String, regularMarketPrice: Schema.optionalKey(Schema.Finite) }),
                    timestamp: Schema.Finite.pipe(Schema.Array, Schema.optionalKey),
                    indicators: Schema.Struct({
                        quote: Schema.Array(Schema.Struct({ close: priceListSchema })),
                        adjclose: Schema.Array(Schema.Struct({ adjclose: priceListSchema })).pipe(Schema.optionalKey)
                    }),
                    events: Schema.Struct({
                        splits: Schema.Record(
                            Schema.String,
                            Schema.Struct({ date: Schema.Finite, numerator: Schema.Finite, denominator: Schema.Finite })
                        ).pipe(Schema.optionalKey),
                        dividends: Schema.Record(Schema.String, Schema.Struct({ date: Schema.Finite, amount: Schema.Finite })).pipe(
                            Schema.optionalKey
                        )
                    }).pipe(Schema.optionalKey)
                }).pipe(Schema.Array, Schema.NullOr)
            })
        });
        const request = <S extends Schema.ConstraintDecoder<unknown>>(
            path: string,
            schema: S,
            urlParams: Record<string, string | number>
        ) =>
            Effect.flatMap(
                client.get(`https://query1.finance.yahoo.com/${path}`, { urlParams, headers: { 'User-Agent': 'Budgie/1.0' } }),
                HttpClientResponse.schemaBodyJson(schema)
            ).pipe(Effect.retry({ times: 2, schedule: Schedule.exponential(300) }), Effect.timeout(10000));
        const source = 'yahoo.com';
        const minorUnitCurrencies: Partial<Record<string, string>> = { GBp: 'GBP', GBX: 'GBP', ZAc: 'ZAR', ILA: 'ILS' };
        const chart = Effect.fn('YahooMarketDataService.chart')(function* (symbol: string, from: Date, to: Date) {
            const response = yield* request(`v8/finance/chart/${encodeURIComponent(symbol)}`, chartSchema, {
                period1: Math.floor(from.getTime() / 1000),
                period2: Math.floor(to.getTime() / 1000),
                interval: '1d',
                events: 'div,splits'
            });

            const data = response.chart.result?.at(0);
            if (!isDefined(data)) {
                return null;
            }
            const currency = minorUnitCurrencies[data.meta.currency];
            const divisor = isDefined(currency) ? 100 : 1;
            const toMajorUnits = (prices: readonly (number | null)[]) => prices.map(price => (isDefined(price) ? price / divisor : null));

            return {
                ...data,
                meta: {
                    ...data.meta,
                    currency: currency ?? data.meta.currency,
                    ...(isDefined(data.meta.regularMarketPrice) && { regularMarketPrice: data.meta.regularMarketPrice / divisor })
                },
                indicators: {
                    quote: data.indicators.quote.map(quote => ({ close: toMajorUnits(quote.close) })),
                    adjclose: (data.indicators.adjclose ?? []).map(adjusted => ({ adjclose: toMajorUnits(adjusted.adjclose) }))
                },
                splits: Object.values(data.events?.splits ?? {}),
                dividends: Object.values(data.events?.dividends ?? {}).map(dividend => ({ ...dividend, amount: dividend.amount / divisor }))
            };
        });
        const recentChart = Effect.fnUntraced(function* (symbol: string) {
            const now = yield* DateTime.nowAsDate;

            return yield* chart(symbol, subDays(now, 7), now);
        });

        const buildBackfillJobInput = Effect.fnUntraced(function* (instrumentId: number, quoteInstrumentId: number) {
            const earliestPrice = yield* instrumentDailyMarketPriceRepository.findEarliest(instrumentId, quoteInstrumentId);
            const oldestEntryDate = yield* transactionEntryBaseValuationRepository.findOldestEntryDate([instrumentId]);
            const jobInput: InstrumentMarketDataJobCreateEntityInterface | null =
                isDefined(earliestPrice) && isDefined(oldestEntryDate) && oldestEntryDate < earliestPrice.priceDate
                    ? {
                          instrumentId,
                          quoteInstrumentId,
                          fromDate: oldestEntryDate,
                          toDate: format(subDays(parseISO(earliestPrice.priceDate), 1), DAY_FORMAT),
                          priority: JOB_PRIORITY
                      }
                    : null;

            return jobInput;
        });

        return {
            chart,
            buildBackfillJobInputs: (instrumentIds: readonly number[], baseInstrumentId: number) =>
                Effect.forEach(
                    instrumentIds,
                    Effect.fnUntraced(function* (instrumentId) {
                        const instrument = yield* instrumentRepository.findById(instrumentId);

                        return instrument?.priceProvider === InstrumentPriceProviderEnum.YAHOO
                            ? yield* buildBackfillJobInput(instrument.id, instrument.quoteInstrumentId ?? baseInstrumentId)
                            : null;
                    }),
                    { concurrency: 'unbounded' }
                ),
            isSplitRefetch: Effect.fn('YahooMarketDataService.isSplitRefetch')(function* (
                instrument: Pick<InstrumentEntityInterface, 'priceProvider'> | undefined,
                job: Pick<InstrumentMarketDataJobEntityInterface, 'instrumentId' | 'quoteInstrumentId' | 'fromDate' | 'toDate'>,
                earliestPriceDate: string | null
            ) {
                if (instrument?.priceProvider !== InstrumentPriceProviderEnum.YAHOO || !isDefined(earliestPriceDate)) {
                    return false;
                }

                const latestPrice = yield* instrumentDailyMarketPriceRepository.findLatest(job.instrumentId, job.quoteInstrumentId);

                return isDefined(latestPrice) && job.fromDate <= latestPrice.priceDate && job.toDate >= earliestPriceDate;
            }),
            storeEvents: Effect.fn('YahooMarketDataService.storeEvents')(function* (
                job: Pick<InstrumentMarketDataJobEntityInterface, 'instrumentId' | 'quoteInstrumentId'>,
                events: readonly InstrumentMarketEventCreateEntityInterface[],
                earliestPriceDate: string | null
            ) {
                const inserted = yield* instrumentMarketEventRepository.insertMissing(events);
                const now = yield* DateTime.nowAsDate;
                const isRefetchNeeded = inserted.some(
                    event =>
                        event.type === InstrumentMarketEventTypeEnum.SPLIT &&
                        isDefined(earliestPriceDate) &&
                        event.eventDate > earliestPriceDate
                );

                yield* instrumentMarketDataJobRepository.enqueueMany(
                    isRefetchNeeded && isDefined(earliestPriceDate)
                        ? [
                              {
                                  instrumentId: job.instrumentId,
                                  quoteInstrumentId: job.quoteInstrumentId,
                                  fromDate: earliestPriceDate,
                                  toDate: format(now, DAY_FORMAT),
                                  priority: JOB_PRIORITY
                              }
                          ]
                        : []
                );
            }),
            fetchDailyPrices: Effect.fn('YahooMarketDataService.fetchDailyPrices')(function* (
                instrument: Pick<InstrumentEntityInterface, 'id' | 'code' | 'providerInstrumentId'>,
                job: Pick<InstrumentMarketDataJobEntityInterface, 'quoteInstrumentId' | 'fromDate' | 'toDate'>
            ) {
                const data = yield* chart(
                    instrument.providerInstrumentId ?? instrument.code,
                    parseISO(job.fromDate),
                    addDays(parseISO(job.toDate), 1)
                );
                const toEventDate = (timestamp: number) => format(timestamp * 1000, DAY_FORMAT);
                const toEvent = (type: InstrumentMarketEventTypeEnum, date: number, value: number) => ({
                    instrumentId: instrument.id,
                    type,
                    eventDate: toEventDate(date),
                    value,
                    source
                });
                const prices = (data?.timestamp ?? []).flatMap((timestamp, index): InstrumentDailyMarketPriceCreateEntityInterface[] => {
                    const price = data?.indicators.quote.at(0)?.close.at(index);

                    return isPositiveNumber(price)
                        ? [
                              {
                                  instrumentId: instrument.id,
                                  quoteInstrumentId: job.quoteInstrumentId,
                                  priceDate: toEventDate(timestamp),
                                  price,
                                  adjustedPrice: data?.indicators.adjclose.at(0)?.adjclose.at(index) ?? null,
                                  marketCap: null,
                                  volume: null,
                                  source
                              }
                          ]
                        : [];
                });
                const events: InstrumentMarketEventCreateEntityInterface[] = [
                    ...(data?.splits ?? [])
                        .filter(split => isPositiveNumber(split.numerator) && isPositiveNumber(split.denominator))
                        .map(split => toEvent(InstrumentMarketEventTypeEnum.SPLIT, split.date, split.numerator / split.denominator)),
                    ...(data?.dividends ?? []).map(dividend =>
                        toEvent(InstrumentMarketEventTypeEnum.DIVIDEND, dividend.date, dividend.amount)
                    )
                ];

                return { prices, events };
            }),
            quote: Effect.fn('YahooMarketDataService.quote')(function* (symbol: string) {
                const data = yield* recentChart(symbol);
                const price = data?.meta.regularMarketPrice ?? data?.indicators.quote.at(0)?.close.findLast(isPositiveNumber);

                return isDefined(data) && isPositiveNumber(price) ? { currency: data.meta.currency, price } : null;
            }),
            search: Effect.fn('YahooMarketDataService.search')(function* (query: string) {
                const response = yield* request('v1/finance/search', Schema.Struct({ quotes: Schema.Array(listingSchema) }), {
                    ...Object.fromEntries([['q', query]]),
                    quotesCount: 10,
                    newsCount: 0
                });

                return response.quotes.flatMap((quote): YahooListingInterface[] =>
                    quote.quoteType === 'EQUITY' || quote.quoteType === 'ETF'
                        ? [
                              {
                                  symbol: quote.symbol,
                                  name: quote.longname ?? quote.shortname ?? quote.symbol,
                                  exchange: quote.exchDisp ?? '',
                                  type: quote.quoteType === 'EQUITY' ? InstrumentTypeEnum.EQUITY : InstrumentTypeEnum.ETF
                              }
                          ]
                        : []
                );
            }),
            resolveOrCreate: Effect.fn('YahooMarketDataService.resolveOrCreate')(function* (listing: YahooListingInterface) {
                const code = `YAHOO:${listing.symbol}`;
                const findExisting = Effect.gen(function* () {
                    const byProvider = yield* instrumentRepository.findByProvider(InstrumentPriceProviderEnum.YAHOO, listing.symbol);
                    const byCode = byProvider ?? (yield* instrumentRepository.findByCode(code));

                    return byCode?.priceProvider === InstrumentPriceProviderEnum.YAHOO ? byCode : null;
                });
                const existing = yield* findExisting;
                if (isDefined(existing)) {
                    return existing;
                }
                const data = yield* recentChart(listing.symbol);
                const currency = isDefined(data) ? yield* instrumentRepository.findByCode(data.meta.currency) : null;
                if (!isDefined(currency) || currency.type !== InstrumentTypeEnum.FIAT) {
                    return yield* Effect.die(new Error('Unsupported trading currency'));
                }

                return yield* Db.transaction(
                    Effect.gen(function* () {
                        const instrument = yield* findExisting;
                        if (isDefined(instrument)) {
                            return instrument;
                        }
                        const created = yield* instrumentRepository.create({
                            code,
                            name: listing.name,
                            symbol: listing.symbol.split('.').at(0) ?? listing.symbol,
                            type: listing.type,
                            priceProvider: InstrumentPriceProviderEnum.YAHOO,
                            providerInstrumentId: listing.symbol,
                            quoteInstrumentId: currency.id
                        });
                        const price = data?.meta.regularMarketPrice;
                        if (isPositiveNumber(price)) {
                            yield* exchangeRateRepository.bulkUpsert([
                                { baseInstrumentId: created.id, quoteInstrumentId: currency.id, rate: price, source },
                                { baseInstrumentId: currency.id, quoteInstrumentId: created.id, rate: 1 / price, source }
                            ]);
                        }

                        return created;
                    })
                );
            })
        };
    })
}) {
    static readonly layer = Layer.effect(YahooMarketDataService, YahooMarketDataService.make).pipe(
        Layer.provide([
            InstrumentRepository.layer,
            ExchangeRateRepository.layer,
            InstrumentDailyMarketPriceRepository.layer,
            InstrumentMarketDataJobRepository.layer,
            InstrumentMarketEventRepository.layer,
            TransactionEntryBaseValuationRepository.layer
        ])
    );
}
