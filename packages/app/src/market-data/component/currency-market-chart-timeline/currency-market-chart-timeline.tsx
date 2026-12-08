import { Text, View } from 'react-native';

import { FOOTNOTE_MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/footnote-max-font-size-multiplier.constant';

interface Props {
    readonly startLabel: string;
    readonly endLabel: string;
}

export const CurrencyMarketChartTimeline = ({ startLabel, endLabel }: Props) => (
    <View className="mt-xs min-h-[16px] flex-row items-center justify-between">
        <Text
            className="text-secondary-foreground text-[12px] leading-[16px] tabular-nums"
            numberOfLines={1}
            maxFontSizeMultiplier={FOOTNOTE_MAX_FONT_SIZE_MULTIPLIER}
        >
            {startLabel}
        </Text>
        <Text
            className="text-secondary-foreground text-[12px] leading-[16px] tabular-nums"
            numberOfLines={1}
            maxFontSizeMultiplier={FOOTNOTE_MAX_FONT_SIZE_MULTIPLIER}
        >
            {endLabel}
        </Text>
    </View>
);
