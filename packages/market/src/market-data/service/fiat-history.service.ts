import {
    AccountRepository,
    AccountTypeEnum,
    CurrencyEnum,
    DebtEventRepository,
    InstrumentRepository,
    InstrumentTypeEnum,
    TransactionEntryBaseValuationRepository
} from '@budgie/contracts';
import { addDays } from 'date-fns/addDays';
import { format } from 'date-fns/format';
import { parseISO } from 'date-fns/parseISO';
import * as Arr from 'effect/Array';
import * as Context from 'effect/Context';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Order from 'effect/Order';
import * as Schema from 'effect/Schema';

import { isDefined, isNotEmptyArray, isPositiveNumber } from '@rnw-community/shared';

import { fetchJson } from '../../@generic/utils/fetch-json.util';
import { formatUtcDay } from '../../@generic/utils/format-utc-day.util';
import { ExchangeRatesService } from '../../exchange-rate/service/exchange-rates.service';
import { HistoricalExchangeRateRepository } from '../../historical-exchange-rate/repository/historical-exchange-rate.repository';
import { MARKET_DATA_JOB_MAX_ATTEMPTS, MARKET_DATA_JOB_STALE_LOCK_MS } from '../constant/market-data-job-retry.constant';
import { InstrumentMarketDataJobRepository } from '../repository/instrument-market-data-job.repository';

import type { MarketDataJobResultInterface } from '../interface/market-data-job-result.interface';
import type {
    AccountEntityInterface,
    InstrumentEntityInterface,
    InstrumentMarketDataJobCreateEntityInterface,
    InstrumentMarketDataJobEntityInterface
} from '@budgie/contracts';

export class FiatHistoryService extends Context.Service<FiatHistoryService>()('@budgie/market/FiatHistoryService', {
    make: Effect.gen(function* () {
        const exchangeRatesService = yield* ExchangeRatesService;
        const instrumentRepository = yield* InstrumentRepository;
        const accountRepository = yield* AccountRepository;
        const debtEventRepository = yield* DebtEventRepository;
        const historicalExchangeRateRepository = yield* HistoricalExchangeRateRepository;
        const instrumentMarketDataJobRepository = yield* InstrumentMarketDataJobRepository;
        const transactionEntryBaseValuationRepository = yield* TransactionEntryBaseValuationRepository;
        const dataWindowDays = 365;
        const frankfurterApiUrl = 'https://api.frankfurter.dev/v2';
        const fetchTimeoutMs = 10_000;
        const jobPriority = 5;
        const maxFiatRateGapDays = 7;
        const rateDateFormat = 'yyyy-MM-dd';
        const frankfurterCurrenciesResponseSchema = Schema.Array(Schema.Struct({ iso_code: Schema.String }));
        const frankfurterRatesResponseSchema = Schema.Array(
            Schema.Struct({
                date: Schema.String.check(Schema.isPattern(/^\d{4}-\d{2}-\d{2}$/u)),
                quote: Schema.String,
                rate: Schema.Finite
            })
        );

        const shiftDay = (day: string, days: number) => format(addDays(parseISO(day), days), rateDateFormat);

        const hasOpenJob = (instrumentId: number, quoteInstrumentId: number) =>
            Effect.flatMap(DateTime.now, now =>
                instrumentMarketDataJobRepository.hasOpen(
                    instrumentId,
                    quoteInstrumentId,
                    MARKET_DATA_JOB_MAX_ATTEMPTS,
                    DateTime.toDateUtc(DateTime.subtractDuration(now, MARKET_DATA_JOB_STALE_LOCK_MS))
                )
            );

        const getHeldFiatInstruments = Effect.fn('FiatHistoryService.getHeldFiatInstruments')(function* (
            instrumentById: ReadonlyMap<number, InstrumentEntityInterface>
        ) {
            const baseInstrument = yield* exchangeRatesService.getBaseInstrument();
            const euroInstrument = yield* instrumentRepository.findByCode(CurrencyEnum.EUR);

            if (!isDefined(baseInstrument) || !isDefined(euroInstrument)) {
                return null;
            }

            const accounts = yield* accountRepository.getAllActiveAccounts;
            const heldInstrumentIds = new Set([
                baseInstrument.id,
                ...accounts.map(account => account.instrumentId),
                ...accounts
                    .map(account => instrumentById.get(account.instrumentId))
                    .filter(isDefined)
                    .map(instrument => instrument.quoteInstrumentId)
            ]);
            const unsupportedInstrumentIds = yield* Effect.map(
                instrumentMarketDataJobRepository.findUnsupportedInstrumentIds(euroInstrument.id),
                instrumentIds => new Set(instrumentIds)
            );
            const fiatInstruments = yield* instrumentRepository.findByType(InstrumentTypeEnum.FIAT);

            return {
                accounts,
                baseInstrumentId: baseInstrument.id,
                euroInstrumentId: euroInstrument.id,
                instruments: fiatInstruments.filter(
                    instrument =>
                        heldInstrumentIds.has(instrument.id) &&
                        !unsupportedInstrumentIds.has(instrument.id) &&
                        instrument.id !== euroInstrument.id
                )
            };
        });

        const findOldestDate = Effect.fnUntraced(function* (
            currencyId: number,
            baseInstrumentId: number,
            accounts: readonly AccountEntityInterface[],
            instrumentById: ReadonlyMap<number, InstrumentEntityInterface>
        ) {
            const relatedAccounts =
                currencyId === baseInstrumentId
                    ? accounts
                    : accounts.filter(
                          account =>
                              account.instrumentId === currencyId ||
                              instrumentById.get(account.instrumentId)?.quoteInstrumentId === currencyId
                      );
            const oldestEntryDate = yield* transactionEntryBaseValuationRepository.findOldestEntryDate(
                relatedAccounts.map(account => account.instrumentId)
            );
            const oldestDebtDay = yield* debtEventRepository.findOldestEventDay(
                relatedAccounts.filter(account => account.type === AccountTypeEnum.DEBT).map(account => account.id)
            );
            const accountStartDays = relatedAccounts
                .filter(account => account.instrumentId !== baseInstrumentId)
                .map(account => formatUtcDay(account.createdAt));

            return Arr.sort([oldestEntryDate, oldestDebtDay, ...accountStartDays].filter(isDefined), Order.String).at(0);
        });

        const buildForwardFromDate = Effect.fnUntraced(function* (
            instruments: readonly InstrumentEntityInterface[],
            euroInstrumentId: number,
            windowDate: string
        ) {
            const gapStartDates = yield* Effect.forEach(
                instruments,
                instrument =>
                    historicalExchangeRateRepository.findGapStartDate(instrument.id, euroInstrumentId, windowDate, maxFiatRateGapDays),
                { concurrency: 'unbounded' }
            );

            return Arr.sort(
                gapStartDates.map(gapStartDate => (isDefined(gapStartDate) ? shiftDay(gapStartDate, 1) : windowDate)),
                Order.String
            ).at(0);
        });

        const buildLeadingJobInput = Effect.fnUntraced(function* (
            currencyId: number,
            euroInstrumentId: number,
            fromDate: string,
            today: string
        ) {
            const earliestRate = yield* historicalExchangeRateRepository.findEarliest(currencyId, euroInstrumentId);
            const toDate = isDefined(earliestRate) ? shiftDay(earliestRate.rateDate, -1) : today;

            if (
                fromDate > toDate ||
                (yield* hasOpenJob(currencyId, euroInstrumentId)) ||
                (yield* instrumentMarketDataJobRepository.hasCompletedCovering(currencyId, euroInstrumentId, fromDate, toDate))
            ) {
                return null;
            }

            const input: InstrumentMarketDataJobCreateEntityInterface = {
                instrumentId: currencyId,
                quoteInstrumentId: euroInstrumentId,
                fromDate,
                toDate,
                priority: jobPriority
            };

            return input;
        });

        return {
            buildJobInputs: Effect.fn('FiatHistoryService.buildJobInputs')(function* (
                instrumentById: ReadonlyMap<number, InstrumentEntityInterface>
            ) {
                const heldFiatInstruments = yield* getHeldFiatInstruments(instrumentById);

                if (!isDefined(heldFiatInstruments) || !isNotEmptyArray(heldFiatInstruments.instruments)) {
                    return [];
                }

                const { accounts, baseInstrumentId, euroInstrumentId, instruments } = heldFiatInstruments;
                const today = yield* Effect.map(DateTime.nowAsDate, formatUtcDay);
                const windowDate = shiftDay(today, 1 - dataWindowDays);
                const forwardFromDate = (yield* hasOpenJob(euroInstrumentId, euroInstrumentId))
                    ? null
                    : yield* buildForwardFromDate(instruments, euroInstrumentId, windowDate);
                const forwardInput: InstrumentMarketDataJobCreateEntityInterface | null =
                    isDefined(forwardFromDate) && forwardFromDate <= today
                        ? {
                              instrumentId: euroInstrumentId,
                              quoteInstrumentId: euroInstrumentId,
                              fromDate: forwardFromDate,
                              toDate: today,
                              priority: jobPriority
                          }
                        : null;
                const leadingInputs = yield* Effect.forEach(
                    instruments,
                    Effect.fnUntraced(function* (instrument) {
                        const oldestDate = yield* findOldestDate(instrument.id, baseInstrumentId, accounts, instrumentById);
                        const fromDate = isDefined(oldestDate) && oldestDate < windowDate ? oldestDate : windowDate;

                        return yield* buildLeadingJobInput(instrument.id, euroInstrumentId, fromDate, today);
                    })
                );

                return [forwardInput, ...leadingInputs].filter(isDefined);
            }),
            fetchJobData: Effect.fn('FiatHistoryService.fetchJobData')(function* (job: InstrumentMarketDataJobEntityInterface) {
                const allInstruments = yield* instrumentRepository.getAll;
                const heldFiatInstruments = yield* getHeldFiatInstruments(
                    new Map(allInstruments.map(instrument => [instrument.id, instrument]))
                );
                const instruments = (heldFiatInstruments?.instruments ?? []).filter(
                    instrument => job.instrumentId === job.quoteInstrumentId || instrument.id === job.instrumentId
                );
                const currencies = yield* fetchJson(`${frankfurterApiUrl}/currencies`, frankfurterCurrenciesResponseSchema, fetchTimeoutMs);
                const supportedCodes = new Set(currencies.map(currency => currency.iso_code));
                const supportedInstruments = instruments.filter(instrument => supportedCodes.has(instrument.code));
                const instrumentIdByCode = new Map(supportedInstruments.map(instrument => [instrument.code, instrument.id]));
                const rates = isNotEmptyArray(supportedInstruments)
                    ? yield* fetchJson(`${frankfurterApiUrl}/rates`, frankfurterRatesResponseSchema, fetchTimeoutMs, {
                          base: CurrencyEnum.EUR,
                          quotes: supportedInstruments.map(instrument => instrument.code).join(','),
                          from: job.fromDate,
                          to: job.toDate
                      })
                    : [];

                return {
                    prices: [],
                    rates: rates.flatMap(({ date, quote, rate }) => {
                        const sourceInstrumentId = instrumentIdByCode.get(quote);

                        return isDefined(sourceInstrumentId) && isPositiveNumber(rate)
                            ? [{ sourceInstrumentId, targetInstrumentId: job.quoteInstrumentId, rateDate: date, rate: 1 / rate }]
                            : [];
                    }),
                    unsupportedInstruments: instruments.filter(instrument => !supportedCodes.has(instrument.code))
                } satisfies MarketDataJobResultInterface;
            })
        };
    })
}) {
    static readonly layer = Layer.effect(FiatHistoryService, FiatHistoryService.make).pipe(
        Layer.provide([
            ExchangeRatesService.layer,
            InstrumentRepository.layer,
            AccountRepository.layer,
            DebtEventRepository.layer,
            HistoricalExchangeRateRepository.layer,
            InstrumentMarketDataJobRepository.layer,
            TransactionEntryBaseValuationRepository.layer
        ])
    );
}
