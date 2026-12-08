import { useLingui } from '@lingui/react/macro';

import { useIsAmountProtected } from '../../@generic/hook/use-is-amount-protected.hook';
import { useFormatDigits } from '../../i18n/hook/use-format-digits.hook';
import { MarketChartValueKindEnum } from '../enum/market-chart-value-kind.enum';
import { getMarketPriceFractionDigits } from '../utils/get-market-price-fraction-digits.util';

const MIN_FRACTION_DIGITS = 2;

export const useMarketChartValueFormatter = (values: readonly number[], valueKind: MarketChartValueKindEnum) => {
    const { t } = useLingui();
    const formatDigits = useFormatDigits(MIN_FRACTION_DIGITS, getMarketPriceFractionDigits(values.at(-1) ?? 0));
    const isAmountProtected = useIsAmountProtected();
    const hidden = t`hidden amount`;
    const isMasked = valueKind === MarketChartValueKindEnum.NET_WORTH && isAmountProtected;

    return (value: number, symbol: string) => (isMasked ? hidden : formatDigits(value, symbol));
};
