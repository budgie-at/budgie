import { convertFromMicroUnits } from '@budgie/contracts';
import { useState } from 'react';
import { View } from 'react-native';

import { CurrencyMarketChart } from '../../../market-data/component/currency-market-chart/currency-market-chart';
import { MIN_CHART_POINTS } from '../../../market-data/constant/min-chart-points.constant';
import { MarketChartValueKindEnum } from '../../../market-data/enum/market-chart-value-kind.enum';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';

import type { FinanceChatSavingsPointInterface } from '@budgie/finance-chat';

interface Props {
    readonly points: readonly FinanceChatSavingsPointInterface[];
}

export const FinanceChatSavings = ({ points }: Props) => {
    const [selectedIndex, setSelectedIndex] = useState<number | null>(null);

    const startLabel = points.at(0)?.label ?? '';
    const endLabel = points.at(-1)?.label ?? '';
    const rangeLabel = `${startLabel} – ${endLabel}`;
    const prices = points.map(({ date, amount, label, formatted, partial }) => ({
        price: convertFromMicroUnits(amount),
        priceDate: date,
        isEstimated: partial,
        readout: { label, value: formatted }
    }));

    if (points.length < MIN_CHART_POINTS) {
        return null;
    }

    return (
        <View className="mt-[12px]">
            <CurrencyMarketChart
                prices={prices}
                selectedIndex={selectedIndex}
                rangeLabel={rangeLabel}
                startLabel={startLabel}
                endLabel={endLabel}
                testID={FinanceChatSelector.Savings}
                valueKind={MarketChartValueKindEnum.SAVINGS}
                onScrub={setSelectedIndex}
            />
        </View>
    );
};
