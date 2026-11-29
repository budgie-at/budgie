import { use } from 'react';

import { useProtectedAmountLabel } from '../../@generic/hook/use-protected-amount-label.hook';
import { YieldScreenContext } from '../context/yield-screen.context';

export const useYieldAmountLabel = () => useProtectedAmountLabel(use(YieldScreenContext).decimalPlaces);
