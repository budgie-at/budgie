import {
    AccountRepository,
    CurrencyEnum,
    Db,
    InstrumentPriceProviderEnum,
    InstrumentRepository,
    InstrumentTypeEnum
} from '@budgie/contracts';
import { subDays } from 'date-fns/subDays';
import * as Arr from 'effect/Array';
import * as Cause from 'effect/Cause';
import * as Clock from 'effect/Clock';
import * as Context from 'effect/Context';
import * as DateTime from 'effect/DateTime';
import * as Duration from 'effect/Duration';
import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';
import * as FiberMap from 'effect/FiberMap';
import * as Headers from 'effect/http/Headers';
import * as HttpClient from 'effect/http/HttpClient';
import * as HttpClientResponse from 'effect/http/HttpClientResponse';
import * as Latch from 'effect/Latch';
import * as Layer from 'effect/Layer';
import * as Ref from 'effect/Ref';
import * as Result from 'effect/Result';
import * as Schema from 'effect/Schema';
import * as Semaphore from 'effect/Semaphore';

import { isDefined, isEmptyArray, isNotEmptyArray, isPositiveNumber } from '@rnw-community/shared';

import { fetchJson } from '../../@generic/utils/fetch-json.util';
import { HistoricalExchangeRateRepository } from '../../historical-exchange-rate/repository/historical-exchange-rate.repository';
import { YahooMarketDataService } from '../../market-data/service/yahoo-market-data.service';
import { ExchangeRateRepository } from '../repository/exchange-rate.repository';

import { ExchangeRatesService } from './exchange-rates.service';

import type {
    ExchangeRateCreateEntityInterface,
    HistoricalExchangeRateEntityInterface,
    InstrumentEntityInterface
} from '@budgie/contracts';

export class ExchangeRatesSyncService extends Context.Service<ExchangeRatesSyncService>()('@budgie/market/ExchangeRatesSyncService', {
    make: Effect.gen(function* () {
        const yahooMarketDataService = yield* YahooMarketDataService;
        const accountRepository = yield* AccountRepository;
        const exchangeRateRepository = yield* ExchangeRateRepository;
        const historicalExchangeRateRepository = yield* HistoricalExchangeRateRepository;
        const instrumentRepository = yield* InstrumentRepository;
        const exchangeRatesService = yield* ExchangeRatesService;
        const coingeckoSimplePriceApiUrl = 'https://api.coingecko.com/api/v3/simple/price';
        const exchangeRateApiUrl = 'https://api.exchangerate-api.com/v4/latest';
        const cryptoRateSyncBatchSize = 40;
        const fetchTimeoutMs = 5000;
        const httpFetchConcurrency = 4;
        const syncCooldownMs = 5 * 60 * 1000;
        const failedSyncCooldownMs = 60 * 1000;
        const firstFailedStatus = 300;
        const exchangeRateApiResponseSchema = Schema.Struct({
            base: Schema.String,
            date: Schema.String,
            rates: Schema.Record(Schema.String, Schema.Finite)
        });
        const coinGeckoSimplePriceResponseSchema = Schema.Record(Schema.String, Schema.Record(Schema.String, Schema.Finite));
        const syncPermit = yield* Semaphore.make(1);
        const freshUntilMsByKey = new Map<string, number>();
        const callerWaitMs = 2 * fetchTimeoutMs;
        const blockedUntilMsByHost = new Map<string, number>();
        const pendingRefreshes = yield* FiberMap.make<string>();
        const getElapsedMs = Effect.map(Clock.monotonicTimeNanos, nanos => Duration.toMillis(Duration.nanos(nanos)));

        const getBlockedMs = (url: string) =>
            Effect.map(getElapsedMs, now => Math.max((blockedUntilMsByHost.get(new URL(url).host) ?? 0) - now, 0));

        const releaseCallerIfLong = (released: Latch.Latch, waitMs: number) => (waitMs > fetchTimeoutMs ? released.open : Effect.void);

        const awaitHost = Effect.fnUntraced(function* (url: string, released: Latch.Latch) {
            let blockedMs = yield* getBlockedMs(url);

            while (isPositiveNumber(blockedMs)) {
                yield* releaseCallerIfLong(released, blockedMs);
                yield* Effect.sleep(blockedMs);
                blockedMs = yield* getBlockedMs(url);
            }
        });

        const respectRetryAfter = (released: Latch.Latch, hasFailed: Ref.Ref<boolean>) => (client: HttpClient.HttpClient) =>
            HttpClient.transform(client, (send, request) =>
                Effect.gen(function* () {
                    let blockedMs = yield* getBlockedMs(request.url);

                    while (isPositiveNumber(blockedMs) && blockedMs <= fetchTimeoutMs) {
                        yield* Effect.sleep(blockedMs);
                        blockedMs = yield* getBlockedMs(request.url);
                    }

                    if (isPositiveNumber(blockedMs)) {
                        yield* releaseCallerIfLong(released, blockedMs);
                        const headers = { 'retry-after': String(Math.ceil(blockedMs / 1000)) };

                        return HttpClientResponse.fromWeb(request, new Response(null, { status: 429, headers }));
                    }

                    const response = yield* send.pipe(Effect.onError(() => Ref.set(hasFailed, true)));

                    if (response.status >= firstFailedStatus) {
                        yield* Ref.set(hasFailed, true);
                    }

                    const retryAfter = Headers.parseRetryAfter(response.headers['retry-after'] ?? '');

                    if (HttpClient.isTransientResponse(response) && Result.isSuccess(retryAfter)) {
                        const wallNowMs = yield* Clock.currentTimeMillis;
                        const delayMs = Duration.toMillis(Headers.retryAfterDelay(retryAfter.success, wallNowMs));
                        const { host } = new URL(request.url);
                        const blockedUntilMs = (yield* getElapsedMs) + delayMs;
                        blockedUntilMsByHost.set(host, Math.max(blockedUntilMs, blockedUntilMsByHost.get(host) ?? 0));
                        yield* releaseCallerIfLong(released, delayMs);
                    }

                    return response;
                })
            );

        const buildRatePairInputs = (
            baseInstrumentId: number,
            quoteInstrumentId: number,
            rate: number,
            source: string
        ): ExchangeRateCreateEntityInterface[] => [
            { baseInstrumentId, quoteInstrumentId, rate, source },
            { baseInstrumentId: quoteInstrumentId, quoteInstrumentId: baseInstrumentId, rate: 1 / rate, source }
        ];

        const buildLatestFiatRateInputs = (
            baseInstrument: InstrumentEntityInterface,
            instruments: InstrumentEntityInterface[],
            rates: Record<string, number>
        ): ExchangeRateCreateEntityInterface[] =>
            instruments.flatMap(instrument => {
                const rate = rates[instrument.code];

                return instrument.code === baseInstrument.code || !isPositiveNumber(rate)
                    ? []
                    : buildRatePairInputs(baseInstrument.id, instrument.id, rate, 'exchangerate-api.com');
            });

        const buildHistoricalEuroRateInputs = (
            euroInstrument: InstrumentEntityInterface | undefined,
            instruments: InstrumentEntityInterface[],
            rates: Record<string, number>,
            rateDate: string
        ): HistoricalExchangeRateEntityInterface[] => {
            const euroRate = rates[CurrencyEnum.EUR];

            if (!isDefined(euroInstrument) || !isPositiveNumber(euroRate)) {
                return [];
            }

            return instruments.flatMap(instrument => {
                const rate = rates[instrument.code];

                return instrument.id === euroInstrument.id || !isPositiveNumber(rate)
                    ? []
                    : [{ sourceInstrumentId: instrument.id, targetInstrumentId: euroInstrument.id, rateDate, rate: euroRate / rate }];
            });
        };

        const fetchFiatRates = Effect.fn('ExchangeRatesSyncService.fetchFiatRates')(function* (baseInstrument: InstrumentEntityInterface) {
            const instruments = yield* instrumentRepository.findByType(InstrumentTypeEnum.FIAT);
            const euroInstrument = yield* instrumentRepository.findByCode(CurrencyEnum.EUR);

            return yield* fetchJson(`${exchangeRateApiUrl}/${baseInstrument.code}`, exchangeRateApiResponseSchema, fetchTimeoutMs).pipe(
                Effect.map(apiData => ({
                    latestInputs: buildLatestFiatRateInputs(baseInstrument, instruments, apiData.rates),
                    historicalInputs: buildHistoricalEuroRateInputs(euroInstrument, instruments, apiData.rates, apiData.date)
                })),
                Effect.orElseSucceed(() => ({
                    latestInputs: buildLatestFiatRateInputs(baseInstrument, instruments, { USD: 1 }),
                    historicalInputs: []
                }))
            );
        });

        const fetchCryptoRateBatch = Effect.fn('ExchangeRatesSyncService.fetchCryptoRateBatch')(function* (
            baseInstrument: InstrumentEntityInterface,
            instruments: InstrumentEntityInterface[]
        ) {
            const providerInstrumentIds = [...new Set(instruments.map(instrument => instrument.providerInstrumentId).filter(isDefined))];

            if (!isNotEmptyArray(providerInstrumentIds)) {
                return [];
            }

            const quoteCode = baseInstrument.code.toLowerCase();
            const prices = yield* fetchJson(coingeckoSimplePriceApiUrl, coinGeckoSimplePriceResponseSchema, fetchTimeoutMs, {
                ids: providerInstrumentIds.join(','),
                vs_currencies: quoteCode
            }).pipe(Effect.orElseSucceed((): Record<string, Record<string, number>> => ({})));

            return instruments.flatMap(instrument => {
                const price = isDefined(instrument.providerInstrumentId) ? prices[instrument.providerInstrumentId]?.[quoteCode] : null;

                return isPositiveNumber(price) ? buildRatePairInputs(instrument.id, baseInstrument.id, price, 'coingecko.com') : [];
            });
        });

        const fetchYahooRates = Effect.fnUntraced(function* () {
            const accounts = yield* accountRepository.getAllActiveAccounts;
            const instruments = (yield* instrumentRepository.getAll).filter(
                instrument =>
                    instrument.priceProvider === InstrumentPriceProviderEnum.YAHOO &&
                    isDefined(instrument.quoteInstrumentId) &&
                    accounts.some(account => account.instrumentId === instrument.id)
            );
            const fetched = yield* Effect.forEach(
                instruments,
                Effect.fnUntraced(function* (instrument) {
                    const now = yield* DateTime.nowAsDate;
                    const data = yield* yahooMarketDataService
                        .chart(instrument.providerInstrumentId ?? instrument.code, subDays(now, 7), now)
                        .pipe(Effect.orElseSucceed(() => null));
                    const price = data?.meta.regularMarketPrice;

                    if (!isPositiveNumber(price) || !isDefined(instrument.quoteInstrumentId)) {
                        return [];
                    }

                    return buildRatePairInputs(instrument.id, instrument.quoteInstrumentId, price, 'yahoo.com');
                }),
                { concurrency: httpFetchConcurrency }
            );

            return fetched.flat();
        });

        const deduplicateLatestInputs = (inputs: readonly ExchangeRateCreateEntityInterface[]): ExchangeRateCreateEntityInterface[] => {
            const byPair = new Map<string, ExchangeRateCreateEntityInterface>();

            for (const input of inputs) {
                byPair.set(`${input.baseInstrumentId}:${input.quoteInstrumentId}`, input);
            }

            return [...byPair.values()];
        };

        const filterChangedLatestInputs = Effect.fnUntraced(function* (inputs: ExchangeRateCreateEntityInterface[]) {
            if (isEmptyArray(inputs)) {
                return [];
            }

            const existingRows = yield* exchangeRateRepository.findAllPairs;
            const existingByPair = new Map(existingRows.map(row => [`${row.baseInstrumentId}:${row.quoteInstrumentId}`, row] as const));

            return inputs.filter(input => {
                const existing = existingByPair.get(`${input.baseInstrumentId}:${input.quoteInstrumentId}`);

                return !isDefined(existing) || existing.rate !== input.rate || (existing.source ?? null) !== (input.source ?? null);
            });
        });

        const filterChangedHistoricalInputs = Effect.fnUntraced(function* (inputs: HistoricalExchangeRateEntityInterface[]) {
            if (isEmptyArray(inputs)) {
                return [];
            }

            const rateDates = [...new Set(inputs.map(input => input.rateDate))];
            const existingRows = yield* historicalExchangeRateRepository.findByRateDates(rateDates);
            const existingByKey = new Map(
                existingRows.map(row => [`${row.sourceInstrumentId}:${row.targetInstrumentId}:${row.rateDate}`, row.rate] as const)
            );

            return inputs.filter(input => {
                const existingRate = existingByKey.get(`${input.sourceInstrumentId}:${input.targetInstrumentId}:${input.rateDate}`);

                return !isDefined(existingRate) || existingRate !== input.rate;
            });
        });

        const persistRates = Effect.fnUntraced(function* (
            latestInputs: ExchangeRateCreateEntityInterface[],
            historicalInputs: HistoricalExchangeRateEntityInterface[]
        ) {
            const [changedLatestInputs, changedHistoricalInputs] = yield* Effect.all([
                filterChangedLatestInputs(deduplicateLatestInputs(latestInputs)),
                filterChangedHistoricalInputs(historicalInputs)
            ]);

            if (isNotEmptyArray(changedLatestInputs) || isNotEmptyArray(changedHistoricalInputs)) {
                yield* Db.transaction(
                    Effect.all(
                        [
                            exchangeRateRepository.bulkUpsert(changedLatestInputs),
                            historicalExchangeRateRepository.bulkUpsert(changedHistoricalInputs)
                        ],
                        { discard: true }
                    )
                );
            }
        });

        const makeRateWriter = Effect.map(
            Ref.make<readonly (readonly [ExchangeRateCreateEntityInterface[], HistoricalExchangeRateEntityInterface[]])[] | null>([]),
            buffer => ({
                write: (latestInputs: ExchangeRateCreateEntityInterface[], historicalInputs: HistoricalExchangeRateEntityInterface[]) =>
                    Effect.flatten(
                        Ref.modify(buffer, items =>
                            isDefined(items)
                                ? [Effect.void, [...items, [latestInputs, historicalInputs] as const]]
                                : [persistRates(latestInputs, historicalInputs), null]
                        )
                    ),
                flush: Ref.getAndSet(buffer, null).pipe(
                    Effect.flatMap(items =>
                        persistRates(
                            (items ?? []).flatMap(([latestInputs]) => latestInputs),
                            (items ?? []).flatMap(([, historicalInputs]) => historicalInputs)
                        )
                    ),
                    Effect.onError(() =>
                        Effect.sync(() => {
                            freshUntilMsByKey.clear();
                        })
                    )
                )
            })
        );

        const refreshFiatRates = (baseInstrument: InstrumentEntityInterface, write: typeof persistRates) => (released: Latch.Latch) =>
            awaitHost(exchangeRateApiUrl, released).pipe(
                Effect.andThen(fetchFiatRates(baseInstrument)),
                Effect.flatMap(rates => write(rates.latestInputs, rates.historicalInputs))
            );

        const refreshCryptoRates = (baseInstrument: InstrumentEntityInterface, write: typeof persistRates) =>
            Effect.fn('ExchangeRatesSyncService.refreshCryptoRates')(function* (released: Latch.Latch) {
                const instruments = yield* instrumentRepository.findByTypeAndPriceProviderWithProviderInstrumentId(
                    InstrumentTypeEnum.CRYPTO,
                    InstrumentPriceProviderEnum.COINGECKO
                );
                yield* Effect.forEach(
                    Arr.chunksOf(instruments, cryptoRateSyncBatchSize),
                    batch =>
                        awaitHost(coingeckoSimplePriceApiUrl, released).pipe(
                            Effect.andThen(fetchCryptoRateBatch(baseInstrument, batch)),
                            Effect.flatMap(inputs => write(inputs, [])),
                            Effect.andThen(Effect.sleep(1))
                        ),
                    { concurrency: httpFetchConcurrency, discard: true }
                );
            });

        const startRefresh = Effect.fnUntraced(function* <E, R>(
            key: string,
            url: string | null,
            refresh: (released: Latch.Latch) => Effect.Effect<void, E, R>
        ) {
            const released = yield* Latch.make();
            const isFresh = (yield* Clock.currentTimeMillis) < (freshUntilMsByKey.get(key) ?? 0);
            const blockedMs = isDefined(url) ? yield* getBlockedMs(url) : 0;

            if (isFresh || (isPositiveNumber(blockedMs) && (yield* FiberMap.has(pendingRefreshes, key)))) {
                return { released, fiber: null };
            }

            const hasFailed = yield* Ref.make(false);
            const fiber = yield* FiberMap.run(
                pendingRefreshes,
                key,
                refresh(released).pipe(
                    Effect.updateService(HttpClient.HttpClient, respectRetryAfter(released, hasFailed)),
                    Effect.andThen(
                        Effect.gen(function* () {
                            const cooldownMs = (yield* Ref.get(hasFailed)) ? failedSyncCooldownMs : syncCooldownMs;
                            const now = yield* Clock.currentTimeMillis;
                            freshUntilMsByKey.set(key, now + cooldownMs);
                        })
                    ),
                    Effect.tapCause(cause => (released.isOpen() && !Cause.hasInterruptsOnly(cause) ? Effect.logError(cause) : Effect.void))
                )
            );

            return { released, fiber };
        });

        return {
            sync: Effect.fn('ExchangeRatesSyncService.sync')(
                function* () {
                    const baseInstrument = yield* exchangeRatesService.getBaseInstrument();

                    if (!isDefined(baseInstrument)) {
                        return;
                    }

                    const { write, flush } = yield* makeRateWriter;
                    const refreshes = yield* Effect.all([
                        startRefresh(`fiat:${baseInstrument.id}`, exchangeRateApiUrl, refreshFiatRates(baseInstrument, write)),
                        startRefresh(`crypto:${baseInstrument.id}`, coingeckoSimplePriceApiUrl, refreshCryptoRates(baseInstrument, write)),
                        startRefresh('yahoo', null, () => Effect.flatMap(fetchYahooRates(), inputs => write(inputs, [])))
                    ]);

                    yield* Effect.forEach(
                        refreshes,
                        ({ released, fiber }) => (isDefined(fiber) ? Effect.raceFirst(Fiber.join(fiber), released.await) : Effect.void),
                        { concurrency: 'unbounded', discard: true }
                    ).pipe(
                        Effect.timeoutOption(callerWaitMs),
                        Effect.onInterrupt(() =>
                            Effect.forEach(
                                refreshes,
                                ({ released, fiber }) => (isDefined(fiber) && !released.isOpen() ? Fiber.interrupt(fiber) : Effect.void),
                                { discard: true }
                            )
                        ),
                        Effect.ensuring(Effect.forEach(refreshes, ({ released }) => released.open, { discard: true })),
                        Effect.onExit(() => flush)
                    );
                },
                syncPermit.withPermitsIfAvailable(1),
                Effect.asVoid
            )
        };
    })
}) {
    static readonly layer = Layer.effect(ExchangeRatesSyncService, ExchangeRatesSyncService.make).pipe(
        Layer.provide([
            YahooMarketDataService.layer,
            AccountRepository.layer,
            ExchangeRateRepository.layer,
            HistoricalExchangeRateRepository.layer,
            InstrumentRepository.layer,
            ExchangeRatesService.layer
        ])
    );
}
