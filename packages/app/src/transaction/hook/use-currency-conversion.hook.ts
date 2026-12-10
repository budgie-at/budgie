import { convertFromMicroUnits, convertToMicroUnits } from '@budgie/contracts';
import { useAtomValue } from '@effect/atom-react/Hooks';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import { useState } from 'react';

import { isDefined, isPositiveNumber } from '@rnw-community/shared';

import { conversionRateAtom } from './use-converted-amount.hook';

import type { ManualConversionOverrideInterface } from '../interface/manual-conversion-override.interface';

export interface UseCurrencyConversionResult {
    readonly isPending: boolean;
    readonly isCrossCurrency: boolean;
    readonly destinationAmount: number;
    readonly exchangeRate: number;
    readonly isManualRate: boolean;
    readonly convert: (sourceAmount: number, sourceInstrumentId: number, destinationInstrumentId: number) => void;
    readonly setManualDestinationAmount: (sourceAmount: number, destinationAmount: number) => void;
    readonly reset: () => void;
}

const SAME_CURRENCY_ATOM_KEY = '0:0';

export const computeTransferDestinationAmount = (sourceAmount: number, exchangeRate: number): number => {
    if (!isPositiveNumber(sourceAmount)) {
        return 0;
    }

    if (!isPositiveNumber(exchangeRate)) {
        return sourceAmount;
    }

    return convertFromMicroUnits(Math.round(convertToMicroUnits(sourceAmount) / exchangeRate));
};

const resolveConversionSnapshot = (
    isCrossCurrency: boolean,
    currentSourceAmount: number,
    activeManualOverride: ManualConversionOverrideInterface | null,
    rateResult: AsyncResult.AsyncResult<number | null, unknown>
) => {
    if (!isCrossCurrency) {
        return { isCrossCurrency: false, isPending: false, destinationAmount: currentSourceAmount, exchangeRate: 1, isManualRate: false };
    }

    if (isDefined(activeManualOverride)) {
        const isExactOverride = isPositiveNumber(currentSourceAmount) && currentSourceAmount === activeManualOverride.sourceAmount;
        const destinationAmount = isExactOverride
            ? activeManualOverride.destinationAmount
            : computeTransferDestinationAmount(currentSourceAmount, activeManualOverride.exchangeRate);

        return {
            isCrossCurrency: true,
            isPending: false,
            destinationAmount,
            exchangeRate: activeManualOverride.exchangeRate,
            isManualRate: true
        };
    }

    const isSuccess = AsyncResult.isSuccess(rateResult);
    const resolvedRate = isSuccess && isPositiveNumber(rateResult.value) ? rateResult.value : 1;

    return {
        isCrossCurrency: true,
        isPending: isPositiveNumber(currentSourceAmount) && AsyncResult.isInitial(rateResult),
        destinationAmount: isSuccess ? computeTransferDestinationAmount(currentSourceAmount, resolvedRate) : 0,
        exchangeRate: resolvedRate,
        isManualRate: false
    };
};

export const useCurrencyConversion = (
    currentSourceInstrumentId: number,
    currentDestinationInstrumentId: number,
    currentSourceAmount: number
): UseCurrencyConversionResult => {
    const [manualOverride, setManualOverride] = useState<ManualConversionOverrideInterface | null>(null);
    const isCrossCurrency =
        currentSourceInstrumentId !== currentDestinationInstrumentId &&
        [currentSourceInstrumentId, currentDestinationInstrumentId].every(isPositiveNumber);
    const pairKey = `${currentSourceInstrumentId}:${currentDestinationInstrumentId}`;
    const rateAtomKey = isCrossCurrency ? `${currentDestinationInstrumentId}:${currentSourceInstrumentId}` : SAME_CURRENCY_ATOM_KEY;
    const rateResult = useAtomValue(conversionRateAtom(rateAtomKey));
    const activeManualOverride = isDefined(manualOverride) && manualOverride.pairKey === pairKey ? manualOverride : null;

    const convert = (_sourceAmount: number, sourceInstrumentId: number, destinationInstrumentId: number) => {
        const nextPairKey = `${sourceInstrumentId}:${destinationInstrumentId}`;

        setManualOverride(previous => (isDefined(previous) && previous.pairKey !== nextPairKey ? null : previous));
    };

    const setManualDestinationAmount = (sourceAmount: number, destinationAmount: number) => {
        const manualRate = isPositiveNumber(sourceAmount) && isPositiveNumber(destinationAmount) ? sourceAmount / destinationAmount : 1;

        setManualOverride({ pairKey, sourceAmount, destinationAmount, exchangeRate: manualRate });
    };

    const reset = () => {
        setManualOverride(previous => (isDefined(previous) ? null : previous));
    };

    return {
        ...resolveConversionSnapshot(isCrossCurrency, currentSourceAmount, activeManualOverride, rateResult),
        convert,
        setManualDestinationAmount,
        reset
    };
};
