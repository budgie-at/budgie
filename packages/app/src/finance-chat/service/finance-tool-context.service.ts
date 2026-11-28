import { convertFromMicroUnits, InstrumentRepository, SettingsRepository } from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isPositiveNumber } from '@rnw-community/shared';

import { DEFAULT_DECIMAL_PLACES } from '../../i18n/constant/default-decimal-places.constant';
import { formatSymbolAmount } from '../../i18n/utils/format-symbol-amount.util';
import { DEFAULT_INSTRUMENT } from '../../settings/constants/default-instrument.constant';

import type { FinanceToolContextInterface } from '../interface/finance-tool-context.interface';

export class FinanceToolContextService extends Context.Service<FinanceToolContextService>()('@budgie/app/FinanceToolContextService', {
    make: Effect.gen(function* () {
        const settingsRepository = yield* SettingsRepository;
        const instrumentRepository = yield* InstrumentRepository;

        return {
            load: Effect.fn('FinanceToolContextService.load')(function* () {
                const settings = yield* settingsRepository.getSettings();
                const storedInstrument = isPositiveNumber(settings.defaultInstrumentId)
                    ? yield* instrumentRepository.findById(settings.defaultInstrumentId)
                    : null;
                const instrument = storedInstrument ?? DEFAULT_INSTRUMENT;
                const decimalPlaces = settings.showCents ? DEFAULT_DECIMAL_PLACES : 0;
                const numberFormat = new Intl.NumberFormat('en-US', {
                    minimumFractionDigits: decimalPlaces,
                    maximumFractionDigits: decimalPlaces
                });
                const now = yield* DateTime.nowAsDate;
                const context: FinanceToolContextInterface = {
                    now,
                    language: settings.language,
                    instrumentId: instrument.id,
                    symbol: instrument.symbol,
                    isRunwayCryptoIncluded: settings.isRunwayCryptoIncluded,
                    formatAmount: (microUnits, symbol = instrument.symbol) =>
                        formatSymbolAmount(convertFromMicroUnits(microUnits), symbol, absolute => numberFormat.format(absolute))
                };

                return context;
            })
        };
    })
}) {
    static readonly layer = Layer.effect(FinanceToolContextService, FinanceToolContextService.make).pipe(
        Layer.provide([SettingsRepository.layer, InstrumentRepository.layer])
    );
}
