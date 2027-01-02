import Animated, { useAnimatedStyle } from 'react-native-reanimated';

import { isDefined } from '@rnw-community/shared';

import { cn } from '../../../@generic/utils/cn.util';

import type { ViewStyle } from 'react-native';
import type { SharedValue } from 'react-native-reanimated';

interface Props {
    readonly activeIndex: SharedValue<number>;
    readonly committedIndex: number | null;
    readonly xs: readonly number[];
    readonly ys: readonly number[];
    readonly dotClassName: string;
}

const DOT_RADIUS = 7;
const LINE_HALF_WIDTH = 0.5;

export const CurrencyMarketChartCursor = ({ activeIndex, committedIndex, xs, ys, dotClassName }: Props) => {
    const getLineStyle = (index: number): ViewStyle => {
        'worklet';

        return { opacity: index < 0 ? 0 : 1, transform: [{ translateX: (xs[index] ?? 0) - LINE_HALF_WIDTH }] };
    };
    const getDotStyle = (index: number): ViewStyle => {
        'worklet';

        return {
            opacity: index < 0 ? 0 : 1,
            transform: [{ translateX: (xs[index] ?? 0) - DOT_RADIUS }, { translateY: (ys[index] ?? 0) - DOT_RADIUS }]
        };
    };
    const animatedLineStyle = useAnimatedStyle(() => getLineStyle(activeIndex.get()));
    const animatedDotStyle = useAnimatedStyle(() => getDotStyle(activeIndex.get()));
    const lineStyle = isDefined(committedIndex) ? getLineStyle(committedIndex) : animatedLineStyle;
    const dotStyle = isDefined(committedIndex) ? getDotStyle(committedIndex) : animatedDotStyle;

    return (
        <>
            <Animated.View
                pointerEvents="none"
                className="absolute top-[22px] bottom-[22px] left-0 w-px bg-secondary-foreground"
                style={lineStyle}
            />
            <Animated.View
                pointerEvents="none"
                className={cn('absolute top-0 left-0 size-[14px] rounded-full border-2 border-surface', dotClassName)}
                style={dotStyle}
            />
        </>
    );
};
