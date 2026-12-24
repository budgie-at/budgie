import { useLingui } from '@lingui/react/macro';
import { use } from 'react';

import { useIsAmountProtected } from '../../@generic/hook/use-is-amount-protected.hook';
import { YieldScreenContext } from '../context/yield-screen.context';
import { roundYieldDifference } from '../utils/round-yield-difference.util';

import { useYieldAmountLabel } from './use-yield-amount-label.hook';
import { useYieldDecimalPlaces } from './use-yield-decimal-places.hook';

export const useYieldSpokenAmount = () => {
    const { t } = useLingui();
    const formatAmount = useYieldAmountLabel();
    const isAmountProtected = useIsAmountProtected();
    const { symbol } = use(YieldScreenContext);
    const decimalPlaces = useYieldDecimalPlaces();

    return (value: number, tax = 0) =>
        isAmountProtected ? t`hidden amount` : formatAmount(roundYieldDifference(value, tax, decimalPlaces), symbol);
};
