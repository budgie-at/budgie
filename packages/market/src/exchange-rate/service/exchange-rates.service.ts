import { InstrumentRepository, SettingsRepository } from '@budgie/contracts';
import * as Cache from 'effect/Cache';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined, isPositiveNumber } from '@rnw-community/shared';

import { resolveDirectOrInverseRate } from '../../@generic/utils/resolve-direct-or-inverse-rate.util';
import { ExchangeRateRepository } from '../repository/exchange-rate.repository';
import { applyExchangeRateConversion } from '../utils/apply-exchange-rate-conversion.util';

export class ExchangeRatesService extends Context.Service<ExchangeRatesService>()('@budgie/market/ExchangeRatesService', {
    make: Effect.gen(function* () {
        const exchangeRateRepository = yield* ExchangeRateRepository;
        const instrumentRepository = yield* InstrumentRepository;
        const settingsRepository = yield* SettingsRepository;

        const getBaseInstrument = Effect.fn('ExchangeRatesService.getBaseInstrument')(function* () {
            const settings = yield* settingsRepository.getSettings();

            if (isPositiveNumber(settings.defaultInstrumentId)) {
                return yield* instrumentRepository.findById(settings.defaultInstrumentId);
            }

            return yield* instrumentRepository.findByCode('USD');
        });

        const findDirectOrInverseConversionRate = (fromInstrumentId: number, toInstrumentId: number) =>
            resolveDirectOrInverseRate(
                (baseInstrumentId, quoteInstrumentId) => exchangeRateRepository.findByBaseAndQuoteIds(baseInstrumentId, quoteInstrumentId),
                fromInstrumentId,
                toInstrumentId
            );

        const findCurrentConversionRate = Effect.fn('ExchangeRatesService.findCurrentConversionRate')(function* (
            fromInstrumentId: number,
            toInstrumentId: number
        ) {
            if (fromInstrumentId === toInstrumentId) {
                return 1;
            }

            const directExchangeRate = yield* findDirectOrInverseConversionRate(fromInstrumentId, toInstrumentId);

            if (isDefined(directExchangeRate)) {
                return directExchangeRate;
            }

            const baseInstrument = yield* getBaseInstrument();

            if (!isDefined(baseInstrument)) {
                return null;
            }

            const [fromToBaseExchangeRate, baseToTargetExchangeRate] = yield* Effect.all(
                [
                    findDirectOrInverseConversionRate(fromInstrumentId, baseInstrument.id),
                    findDirectOrInverseConversionRate(baseInstrument.id, toInstrumentId)
                ],
                { concurrency: 'unbounded' }
            );

            if (!isDefined(fromToBaseExchangeRate) || !isDefined(baseToTargetExchangeRate)) {
                return null;
            }

            return fromToBaseExchangeRate * baseToTargetExchangeRate;
        });

        const convertAtRate = (amountInMicroUnits: number, exchangeRate: number | null) =>
            isDefined(exchangeRate)
                ? { amount: Math.round(amountInMicroUnits / exchangeRate), exchangeRate }
                : { amount: amountInMicroUnits, exchangeRate: 1 };

        return {
            getBaseInstrument,
            findCurrentConversionRate,
            convert: Effect.fn('ExchangeRatesService.convert')(function* (
                fromInstrumentId: number,
                toInstrumentId: number,
                fromAmountInMicroUnits: number
            ) {
                const exchangeRate = yield* findCurrentConversionRate(toInstrumentId, fromInstrumentId);

                return convertAtRate(fromAmountInMicroUnits, exchangeRate);
            }),
            makeConverter: Effect.fn('ExchangeRatesService.makeConverter')(function* () {
                const rates = yield* Cache.make({
                    capacity: Number.MAX_SAFE_INTEGER,
                    lookup: ([fromInstrumentId, toInstrumentId]: readonly [number, number]) =>
                        findCurrentConversionRate(toInstrumentId, fromInstrumentId)
                });

                return (fromInstrumentId: number, toInstrumentId: number, fromAmountInMicroUnits: number) =>
                    Effect.map(Cache.get(rates, [fromInstrumentId, toInstrumentId] as const), exchangeRate =>
                        convertAtRate(fromAmountInMicroUnits, exchangeRate)
                    );
            }),
            convertStrict: Effect.fn('ExchangeRatesService.convertStrict')(function* (
                fromInstrumentId: number,
                toInstrumentId: number,
                fromAmountInMicroUnits: number
            ) {
                const exchangeRate = yield* findCurrentConversionRate(fromInstrumentId, toInstrumentId);

                return isDefined(exchangeRate) ? applyExchangeRateConversion(fromAmountInMicroUnits, exchangeRate) : null;
            })
        };
    })
}) {
    static readonly layer = Layer.effect(ExchangeRatesService, ExchangeRatesService.make).pipe(
        Layer.provide([ExchangeRateRepository.layer, InstrumentRepository.layer, SettingsRepository.layer])
    );
}
