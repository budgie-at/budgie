import { ExchangeRateEntityTable, InstrumentEntityTable, SettingsEntityTable } from '@budgie/contracts';
import { ExchangeRatesService, applyExchangeRateConversion } from '@budgie/market';
import * as Effect from 'effect/Effect';
import * as AsyncResult from 'effect/reactivity/AsyncResult';

import { isDefined, isPositiveNumber } from '@rnw-community/shared';

import { useLiveAtomValue } from '../../@generic/hook/use-live-atom-value.hook';
import { databaseQueryFamily } from '../../@generic/utils/database-query-family.util';

import type { ConvertedAmountInterface } from '../interface/converted-amount.interface';

export const conversionRateAtom = databaseQueryFamily(
    [ExchangeRateEntityTable, InstrumentEntityTable, SettingsEntityTable],
    ExchangeRatesService,
    (exchangeRatesService, key: string) => {
        const [fromInstrumentId, toInstrumentId] = key.split(':').map(Number);

        return fromInstrumentId === toInstrumentId || !isPositiveNumber(fromInstrumentId) || !isPositiveNumber(toInstrumentId)
            ? Effect.succeed(null)
            : exchangeRatesService.findCurrentConversionRate(fromInstrumentId, toInstrumentId);
    }
);

export const convertMicroUnitsWithRate = (amountInMicroUnits: number, exchangeRate: number | null): ConvertedAmountInterface | null =>
    isDefined(exchangeRate) ? applyExchangeRateConversion(amountInMicroUnits, exchangeRate) : null;

export const useConvertedAmount = (
    fromInstrumentId: number,
    toInstrumentId: number,
    amountInMicroUnits: number
): ConvertedAmountInterface | null => {
    const result = useLiveAtomValue(conversionRateAtom(`${fromInstrumentId}:${toInstrumentId}`));
    const exchangeRate = AsyncResult.isSuccess(result) ? result.value : null;

    return convertMicroUnitsWithRate(amountInMicroUnits, exchangeRate);
};
