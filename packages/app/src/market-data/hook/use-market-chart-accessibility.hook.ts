import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';
import { parseISO } from 'date-fns/parseISO';

import { useFormatDate } from '../../i18n/hook/use-format-date.hook';
import { defaultInstrumentAtom } from '../../settings/constants/settings-atoms.constant';
import { MarketChartValueKindEnum } from '../enum/market-chart-value-kind.enum';

import { useMarketChartValueFormatter } from './use-market-chart-value-formatter.hook';

import type { MarketChartPointInterface } from '../interface/market-chart-point.interface';
import type { AccessibilityActionEvent } from 'react-native';

const ACCESSIBILITY_ACTIONS = [{ name: 'increment' }, { name: 'decrement' }];

// eslint-disable-next-line @typescript-eslint/max-params -- Single-consumer hook keeps its positional arguments per rule 33
export const useMarketChartAccessibility = (
    prices: readonly MarketChartPointInterface[],
    rangeLabel: string,
    selectedIndex: number | null,
    onSelect: (index: number) => void,
    valueKind: MarketChartValueKindEnum
) => {
    const { t } = useLingui();
    const values = prices.map(price => price.price);
    const { symbol } = useAtomValue(defaultInstrumentAtom);
    const { formatDayAndMonthAndYear } = useFormatDate();
    const formatPrice = useMarketChartValueFormatter(values, valueKind);

    const fromLabel = formatPrice(values.at(0) ?? 0, symbol);
    const toLabel = formatPrice(values.at(-1) ?? 0, symbol);
    const highLabel = formatPrice(Math.max(...values), symbol);
    const lowLabel = formatPrice(Math.min(...values), symbol);
    const currentIndex = Math.min(selectedIndex ?? values.length - 1, values.length - 1);
    const dateLabel = formatDayAndMonthAndYear(parseISO(prices.at(currentIndex)?.priceDate ?? ''));
    const priceLabel = formatPrice(values.at(currentIndex) ?? 0, symbol);

    const accessibilityLabel =
        valueKind === MarketChartValueKindEnum.NET_WORTH
            ? t`Net worth chart, ${rangeLabel}, from ${fromLabel} to ${toLabel}, high ${highLabel}, low ${lowLabel}`
            : t`Price chart, ${rangeLabel}, from ${fromLabel} to ${toLabel}, high ${highLabel}, low ${lowLabel}`;

    const handleAccessibilityAction = (event: AccessibilityActionEvent) => {
        const step = event.nativeEvent.actionName === 'increment' ? 1 : -1;

        onSelect(Math.min(Math.max(currentIndex + step, 0), values.length - 1));
    };

    return {
        accessible: true,
        accessibilityRole: 'adjustable',
        accessibilityLabel,
        accessibilityValue: {
            text: prices.at(currentIndex)?.isEstimated === true ? t`${dateLabel}, ${priceLabel}, estimated` : t`${dateLabel}, ${priceLabel}`
        },
        accessibilityActions: ACCESSIBILITY_ACTIONS,
        onAccessibilityAction: handleAccessibilityAction
    } as const;
};
