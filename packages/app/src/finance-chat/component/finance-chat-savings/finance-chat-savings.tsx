import { convertFromMicroUnits } from '@budgie/contracts';
import { Trans } from '@lingui/react/macro';
import { useState } from 'react';
import { Text, View } from 'react-native';

import { CurrencyMarketChart } from '../../../market-data/component/currency-market-chart/currency-market-chart';
import { MIN_CHART_POINTS } from '../../../market-data/constant/min-chart-points.constant';
import { MarketChartValueKindEnum } from '../../../market-data/enum/market-chart-value-kind.enum';
import { FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER } from '../../constant/finance-chat-max-font-size-multiplier.constant';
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
    const prices = points.map(({ date, amount, label, formatted }) => ({
        price: convertFromMicroUnits(amount),
        priceDate: date,
        readout: { label, value: formatted }
    }));

    if (points.length < MIN_CHART_POINTS) {
        return null;
    }

    return (
        <View className="mt-[12px] gap-y-md">
            <Text className="text-secondary-foreground text-[13px]" maxFontSizeMultiplier={FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER}>
                <Trans>Actual savings</Trans>
            </Text>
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
