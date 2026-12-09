import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';
import { parseISO } from 'date-fns/parseISO';
import { useEffect, useEffectEvent } from 'react';

import { isNumber } from '@rnw-community/shared';

import { useFormatDate } from '../../i18n/hook/use-format-date.hook';
import { defaultInstrumentAtom } from '../../settings/constants/settings-atoms.constant';
import { MARKET_CHART_NO_INDEX } from '../constant/market-chart-no-index.constant';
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
    const { isMasked, format } = useMarketChartValueFormatter(values, valueKind);

    const currentIndex = Math.min(selectedIndex ?? values.length - 1, values.length - 1);
    const [fromLabel, toLabel, highLabel, lowLabel, priceLabel] = [
        values.at(0) ?? 0,
        values.at(-1) ?? 0,
        Math.max(...values),
        Math.min(...values),
        values.at(currentIndex) ?? 0
    ].map(value => format(value, symbol));
    const dateLabel = formatDayAndMonthAndYear(parseISO(prices.at(currentIndex)?.priceDate ?? ''));
    const pointLabel = isMasked ? dateLabel : t`${dateLabel}, ${priceLabel}`;

    const chartLabel =
        valueKind === MarketChartValueKindEnum.NET_WORTH
            ? t`Net worth chart, ${rangeLabel}, from ${fromLabel} to ${toLabel}, high ${highLabel}, low ${lowLabel}`
            : t`Price chart, ${rangeLabel}, from ${fromLabel} to ${toLabel}, high ${highLabel}, low ${lowLabel}`;

    const handleAccessibilityAction = (event: AccessibilityActionEvent) => {
        const step = event.nativeEvent.actionName === 'increment' ? 1 : -1;

        onSelect(Math.min(Math.max(currentIndex + step, 0), values.length - 1));
    };
    const handleSelectionReset = useEffectEvent(() => void onSelect(MARKET_CHART_NO_INDEX));

    useEffect(() => {
        if (!isNumber(selectedIndex)) {
            handleSelectionReset();
        }
    }, [selectedIndex]);

    return {
        accessible: true,
        accessibilityRole: 'adjustable',
        accessibilityLabel: isMasked ? t`Net worth chart, ${rangeLabel}` : chartLabel,
        accessibilityValue: { text: prices.at(currentIndex)?.isEstimated === true ? t`${pointLabel}, estimated` : pointLabel },
        accessibilityActions: ACCESSIBILITY_ACTIONS,
        onAccessibilityAction: handleAccessibilityAction
    } as const;
};
