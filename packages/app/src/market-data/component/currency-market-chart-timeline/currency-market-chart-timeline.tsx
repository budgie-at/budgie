import { Text, View } from 'react-native';

import { MARKET_CHART_PADDING_X } from '../../constant/market-chart-padding-x.constant';

interface Props {
    readonly startLabel: string;
    readonly endLabel: string;
    readonly maxFontSizeMultiplier: number;
}

const TIMELINE_STYLE = { paddingHorizontal: MARKET_CHART_PADDING_X };

export const CurrencyMarketChartTimeline = ({ startLabel, endLabel, maxFontSizeMultiplier }: Props) => (
    <View className="mt-xs min-h-[16px] flex-row items-center justify-between gap-x-md" style={TIMELINE_STYLE}>
        <Text
            className="text-secondary-foreground shrink text-[12px] leading-[16px] tabular-nums"
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.7}
            maxFontSizeMultiplier={maxFontSizeMultiplier}
        >
            {startLabel}
        </Text>
        <Text
            className="text-secondary-foreground shrink text-[12px] leading-[16px] tabular-nums"
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.7}
            maxFontSizeMultiplier={maxFontSizeMultiplier}
        >
            {endLabel}
        </Text>
    </View>
);
