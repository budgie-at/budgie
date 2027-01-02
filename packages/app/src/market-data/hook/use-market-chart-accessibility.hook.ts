import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';
import { parseISO } from 'date-fns/parseISO';
import { useEffect, useEffectEvent } from 'react';

import { isDefined, isNumber } from '@rnw-community/shared';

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

    const readValue = (value: number) => {
        const readout = prices.find(point => point.price === value)?.readout?.value;

        if (!isDefined(readout)) {
            return format(value, symbol);
        }

        const amount = readout.replace(/^[-−]/u, '');

        return value < 0 ? t`minus ${amount}` : readout;
    };
    const [fromLabel, toLabel, highLabel, lowLabel] = [values.at(0) ?? 0, values.at(-1) ?? 0, Math.max(...values), Math.min(...values)].map(
        readValue
    );
    const chartLabels: Record<MarketChartValueKindEnum, string> = {
        [MarketChartValueKindEnum.PRICE]: t`Price chart, ${rangeLabel}, from ${fromLabel} to ${toLabel}, high ${highLabel}, low ${lowLabel}`,
        [MarketChartValueKindEnum.NET_WORTH]: t`Net worth chart, ${rangeLabel}, from ${fromLabel} to ${toLabel}, high ${highLabel}, low ${lowLabel}`,
        [MarketChartValueKindEnum.SAVINGS]: t`Actual savings chart, ${rangeLabel}, from ${fromLabel} to ${toLabel}, high ${highLabel}, low ${lowLabel}`
    };

    const currentIndex = Math.min(selectedIndex ?? values.length - 1, values.length - 1);
    const currentPoint = prices.at(currentIndex);
    const priceLabel = readValue(currentPoint?.price ?? 0);
    const dateLabel = currentPoint?.readout?.label ?? formatDayAndMonthAndYear(parseISO(currentPoint?.priceDate ?? ''));
    const isEstimated = currentPoint?.isEstimated === true;
    const pointLabel = isMasked ? dateLabel : t`${dateLabel}, ${priceLabel}`;

    const handleAccessibilityAction = (event: Pick<AccessibilityActionEvent, 'nativeEvent'>) => {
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
        accessibilityLabel: isMasked ? t`Net worth chart, ${rangeLabel}` : chartLabels[valueKind],
        accessibilityValue: { text: isEstimated ? t`${pointLabel}, estimated` : pointLabel },
        accessibilityActions: ACCESSIBILITY_ACTIONS,
        onAccessibilityAction: handleAccessibilityAction
    } as const;
};
