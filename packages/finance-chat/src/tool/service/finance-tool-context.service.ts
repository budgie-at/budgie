import { convertFromMicroUnits, InstrumentRepository, InstrumentTypeEnum, PRECISION, SettingsRepository } from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined, isPositiveNumber } from '@rnw-community/shared';

import { FinanceQuestionLanguage } from '../../engine/constant/finance-question-language.constant';

import { FinanceChatHostConfig } from './finance-chat-host-config.service';

import type { FinanceToolContextInterface } from '../interface/finance-tool-context.interface';

export class FinanceToolContextService extends Context.Service<FinanceToolContextService>()(
    '@budgie/finance-chat/FinanceToolContextService',
    {
        make: Effect.gen(function* () {
            const settingsRepository = yield* SettingsRepository;
            const instrumentRepository = yield* InstrumentRepository;
            const hostConfig = yield* FinanceChatHostConfig;
            const smallestVisibleCents = 0.005;
            const largestVisibleCents = 0.995;
            const quantityInstrumentTypes = new Set([
                InstrumentTypeEnum.CRYPTO,
                InstrumentTypeEnum.EQUITY,
                InstrumentTypeEnum.ETF,
                InstrumentTypeEnum.FUND
            ]);

            return {
                load: Effect.fn('FinanceToolContextService.load')(function* () {
                    const settings = yield* settingsRepository.getSettings();
                    const storedInstrument = isPositiveNumber(settings.defaultInstrumentId)
                        ? yield* instrumentRepository.findById(settings.defaultInstrumentId)
                        : null;
                    const instrument = storedInstrument ?? hostConfig.defaultInstrument;
                    const decimalPlaces = settings.showCents ? hostConfig.defaultDecimalPlaces : 0;
                    const settingFormat = new Intl.NumberFormat('en-US', {
                        minimumFractionDigits: decimalPlaces,
                        maximumFractionDigits: decimalPlaces
                    });
                    const centsFormat = new Intl.NumberFormat('en-US', {
                        minimumFractionDigits: hostConfig.defaultDecimalPlaces,
                        maximumFractionDigits: hostConfig.defaultDecimalPlaces
                    });
                    const quantityFormat = new Intl.NumberFormat('en-US', {
                        minimumFractionDigits: 0,
                        maximumFractionDigits: Math.log10(PRECISION)
                    });
                    const now = yield* DateTime.nowAsDate;
                    const context: FinanceToolContextInterface = {
                        now,
                        language: (yield* FinanceQuestionLanguage) ?? settings.language,
                        instrumentId: instrument.id,
                        symbol: instrument.symbol,
                        currencyCode: instrument.code,
                        isRunwayCryptoIncluded: settings.isRunwayCryptoIncluded,
                        formatPlanAmount: microUnits =>
                            `${microUnits < 0 ? '-' : ''}${instrument.symbol}${centsFormat.format(Math.abs(convertFromMicroUnits(microUnits)))}`,
                        formatAmount: (microUnits, symbol = instrument.symbol, instrumentType = null) => {
                            const value = convertFromMicroUnits(microUnits);
                            const absolute = Math.abs(value);

                            if (isDefined(instrumentType) && quantityInstrumentTypes.has(instrumentType)) {
                                return `${value < 0 ? '-' : ''}${quantityFormat.format(absolute)} ${symbol}`.trim();
                            }

                            const isCentsVisible =
                                decimalPlaces < hostConfig.defaultDecimalPlaces &&
                                absolute >= smallestVisibleCents &&
                                absolute < largestVisibleCents;
                            const digits = (isCentsVisible ? centsFormat : settingFormat).format(absolute);
                            const isZero = Number.parseFloat(digits.replaceAll(',', '')) === 0;

                            return `${value < 0 && !isZero ? '-' : ''}${symbol}${digits}`;
                        }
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
