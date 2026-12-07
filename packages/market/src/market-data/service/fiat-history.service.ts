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
import { InstrumentMarketDataJobRepository } from '../repository/instrument-market-data-job.repository';

import type { MarketDataJobResultInterface } from '../interface/market-data-job-result.interface';
import type {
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

        const getHeldFiatInstruments = Effect.fn('FiatHistoryService.getHeldFiatInstruments')(function* (
            instrumentById: ReadonlyMap<number, InstrumentEntityInterface>
        ) {
            const baseInstrument = yield* exchangeRatesService.getBaseInstrument();
            const euroInstrument = yield* instrumentRepository.findByCode(CurrencyEnum.EUR);

            if (!isDefined(baseInstrument) || !isDefined(euroInstrument)) {
                return null;
            }

            const accounts = yield* accountRepository.getAllActiveAccounts;
            const accountInstrumentIds = accounts.map(account => account.instrumentId);
            const heldInstrumentIds = new Set([
                baseInstrument.id,
                ...accountInstrumentIds,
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
            const oldestEntryDate = yield* transactionEntryBaseValuationRepository.findOldestEntryDate(accountInstrumentIds);
            const oldestDebtDay = yield* debtEventRepository.findOldestEventDay(
                accounts.filter(account => account.type === AccountTypeEnum.DEBT).map(account => account.id)
            );
            const foreignAccountStartDays = accounts
                .filter(account => account.instrumentId !== baseInstrument.id)
                .map(account => formatUtcDay(account.createdAt));

            return {
                euroInstrument,
                oldestDate: Arr.sort([oldestEntryDate, oldestDebtDay, ...foreignAccountStartDays].filter(isDefined), Order.String).at(0),
                instruments: fiatInstruments.filter(
                    instrument =>
                        heldInstrumentIds.has(instrument.id) &&
                        !unsupportedInstrumentIds.has(instrument.id) &&
                        instrument.id !== euroInstrument.id
                )
            };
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
            instruments: readonly InstrumentEntityInterface[],
            euroInstrumentId: number,
            fromDate: string
        ) {
            const earliestRates = yield* Effect.forEach(
                instruments,
                instrument => historicalExchangeRateRepository.findEarliest(instrument.id, euroInstrumentId),
                { concurrency: 'unbounded' }
            );
            const lastEarliestRateDate = Arr.sort(
                earliestRates.filter(isDefined).map(rate => rate.rateDate),
                Order.String
            )
                .filter(rateDate => rateDate > fromDate)
                .at(-1);
            const toDate = isDefined(lastEarliestRateDate) ? shiftDay(lastEarliestRateDate, -1) : null;

            if (
                !isDefined(toDate) ||
                (yield* instrumentMarketDataJobRepository.hasCompletedCovering(euroInstrumentId, euroInstrumentId, fromDate, toDate))
            ) {
                return null;
            }

            const input: InstrumentMarketDataJobCreateEntityInterface = {
                instrumentId: euroInstrumentId,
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

                const { euroInstrument, instruments, oldestDate } = heldFiatInstruments;
                const today = yield* Effect.map(DateTime.nowAsDate, formatUtcDay);
                const windowDate = shiftDay(today, 1 - dataWindowDays);
                const forwardFromDate = yield* buildForwardFromDate(instruments, euroInstrument.id, windowDate);
                const forwardInput: InstrumentMarketDataJobCreateEntityInterface | null =
                    isDefined(forwardFromDate) && forwardFromDate <= today
                        ? {
                              instrumentId: euroInstrument.id,
                              quoteInstrumentId: euroInstrument.id,
                              fromDate: forwardFromDate,
                              toDate: today,
                              priority: jobPriority
                          }
                        : null;
                const leadingInput =
                    isDefined(oldestDate) && oldestDate < windowDate
                        ? yield* buildLeadingJobInput(instruments, euroInstrument.id, oldestDate)
                        : null;

                return [forwardInput, leadingInput].filter(isDefined);
            }),
            fetchJobData: Effect.fn('FiatHistoryService.fetchJobData')(function* (job: InstrumentMarketDataJobEntityInterface) {
                const allInstruments = yield* instrumentRepository.getAll;
                const heldFiatInstruments = yield* getHeldFiatInstruments(
                    new Map(allInstruments.map(instrument => [instrument.id, instrument]))
                );
                const instruments = heldFiatInstruments?.instruments ?? [];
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
