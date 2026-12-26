import { Text, useWindowDimensions } from 'react-native';

import { YIELD_AXIS_LABEL_HEIGHT } from '../../constant/yield-axis-label-height.constant';
import { YIELD_AXIS_MAX_FONT_SIZE_MULTIPLIER } from '../../constant/yield-axis-max-font-size-multiplier.constant';

import type { YieldAxisLabelInterface } from '../../interface/yield-axis-label.interface';

interface Props {
    readonly labels: readonly YieldAxisLabelInterface[];
    readonly width: number;
    readonly gutter: number;
}

export const YieldChartAxisLabels = ({ labels, width, gutter }: Props) => {
    const { fontScale } = useWindowDimensions();
    const labelHeight = YIELD_AXIS_LABEL_HEIGHT * Math.min(fontScale, YIELD_AXIS_MAX_FONT_SIZE_MULTIPLIER);

    return (
        <>
            {labels.map(({ key, y, text }) => {
                const style = { left: width, width: gutter, top: y - labelHeight / 2 };

                return (
                    <Text
                        key={key}
                        pointerEvents="none"
                        numberOfLines={1}
                        maxFontSizeMultiplier={YIELD_AXIS_MAX_FONT_SIZE_MULTIPLIER}
                        className="absolute text-right text-[11px] leading-[14px] tabular-nums text-secondary-foreground"
                        style={style}
                    >
                        {text}
                    </Text>
                );
            })}
        </>
    );
};
