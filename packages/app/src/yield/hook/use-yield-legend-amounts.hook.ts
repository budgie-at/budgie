import { use } from 'react';

import { useIsAmountProtected } from '../../@generic/hook/use-is-amount-protected.hook';
import { useFormatPercent } from '../../i18n/hook/use-format-percent.hook';
import { YieldScreenContext } from '../context/yield-screen.context';
import { formatYieldCompactAmount } from '../utils/format-yield-compact-amount.util';

import { useFormatYieldNumber } from './use-format-yield-number.hook';
import { useYieldAmountLabel } from './use-yield-amount-label.hook';
import { useYieldCompactSuffix } from './use-yield-compact-suffix.hook';

const EMPTY_AMOUNT = '—';

export const useYieldLegendAmounts = (total: number, share: number, isCompact: boolean, isEmpty = false) => {
    const isAmountProtected = useIsAmountProtected();
    const formatAmount = useYieldAmountLabel();
    const formatNumber = useFormatYieldNumber();
    const suffixOf = useYieldCompactSuffix();
    const formatPercent = useFormatPercent();
    const { symbol } = use(YieldScreenContext);

    const exact = isEmpty ? EMPTY_AMOUNT : formatAmount(total, symbol);
    const compact = isAmountProtected || isEmpty || !isCompact ? exact : formatYieldCompactAmount(total, symbol, formatNumber, suffixOf);

    return { exact, amount: compact, share: formatPercent(share) };
};
