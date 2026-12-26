import { use } from 'react';

import { YieldScreenContext } from '../context/yield-screen.context';
import { roundYieldDifference } from '../utils/round-yield-difference.util';

import { useYieldAmountLabel } from './use-yield-amount-label.hook';
import { useYieldDecimalPlaces } from './use-yield-decimal-places.hook';

export const useYieldFormatNet = () => {
    const formatAmount = useYieldAmountLabel();
    const decimalPlaces = useYieldDecimalPlaces();
    const { symbol } = use(YieldScreenContext);

    return (gross: number, tax: number) => ({
        net: formatAmount(roundYieldDifference(gross, tax, decimalPlaces), symbol),
        tax: formatAmount(tax, symbol)
    });
};
