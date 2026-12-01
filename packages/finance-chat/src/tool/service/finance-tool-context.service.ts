import { convertFromMicroUnits, InstrumentRepository, SettingsRepository } from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isPositiveNumber } from '@rnw-community/shared';

import { formatFinanceSymbolAmount } from '../utils/format-finance-symbol-amount.util';

import { FinanceChatHostConfig } from './finance-chat-host-config.service';

import type { FinanceToolContextInterface } from '../interface/finance-tool-context.interface';

export class FinanceToolContextService extends Context.Service<FinanceToolContextService>()(
    '@budgie/finance-chat/FinanceToolContextService',
    {
        make: Effect.gen(function* () {
            const settingsRepository = yield* SettingsRepository;
            const instrumentRepository = yield* InstrumentRepository;
            const hostConfig = yield* FinanceChatHostConfig;

            return {
                load: Effect.fn('FinanceToolContextService.load')(function* () {
                    const settings = yield* settingsRepository.getSettings();
                    const storedInstrument = isPositiveNumber(settings.defaultInstrumentId)
                        ? yield* instrumentRepository.findById(settings.defaultInstrumentId)
                        : null;
                    const instrument = storedInstrument ?? hostConfig.defaultInstrument;
                    const decimalPlaces = settings.showCents ? hostConfig.defaultDecimalPlaces : 0;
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
                            formatFinanceSymbolAmount(convertFromMicroUnits(microUnits), symbol, absolute => numberFormat.format(absolute))
                    };

                    return context;
                })
            };
        })
    }
) {
    static readonly layer = Layer.effect(FinanceToolContextService, FinanceToolContextService.make).pipe(
        Layer.provide([SettingsRepository.layer, InstrumentRepository.layer])
    );
}
