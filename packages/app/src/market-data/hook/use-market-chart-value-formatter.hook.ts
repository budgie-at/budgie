import { useIsAmountProtected } from '../../@generic/hook/use-is-amount-protected.hook';
import { toTrueMinus } from '../../@generic/utils/to-true-minus.util';
import { useDisplayFormatDigits } from '../../i18n/hook/use-display-format-digits.hook';
import { useFormatDigits } from '../../i18n/hook/use-format-digits.hook';
import { MarketChartValueKindEnum } from '../enum/market-chart-value-kind.enum';
import { getMarketPriceFractionDigits } from '../utils/get-market-price-fraction-digits.util';

const MIN_FRACTION_DIGITS = 2;

export const useMarketChartValueFormatter = (values: readonly number[], valueKind: MarketChartValueKindEnum) => {
    const formatPrice = useFormatDigits(MIN_FRACTION_DIGITS, getMarketPriceFractionDigits(values.at(-1) ?? 0));
    const formatMoney = useDisplayFormatDigits();
    const isAmountProtected = useIsAmountProtected();
    const isNetWorth = valueKind === MarketChartValueKindEnum.NET_WORTH;

    return {
        isMasked: isNetWorth && isAmountProtected,
        format: (value: number, symbol: string) => (isNetWorth ? toTrueMinus(formatMoney(value, symbol)) : formatPrice(value, symbol))
    };
};
