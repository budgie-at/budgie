import { parseISO } from 'date-fns/parseISO';
import Animated, { useAnimatedReaction, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { isDefined, isNotEmptyString } from '@rnw-community/shared';

import { FOOTNOTE_MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/footnote-max-font-size-multiplier.constant';
import { EASE_OUT, MOTION_FAST_DURATION } from '../../../@generic/constant/motion.constant';
import { useFormatDate } from '../../../i18n/hook/use-format-date.hook';

import type { MarketChartPointInterface } from '../../interface/market-chart-point.interface';
import type { LayoutChangeEvent, TextStyle } from 'react-native';
import type { SharedValue } from 'react-native-reanimated';

interface Props {
    readonly activeIndex: SharedValue<number>;
    readonly committedIndex: number | null;
    readonly xs: readonly number[];
    readonly chartWidth: number;
    readonly point: Pick<MarketChartPointInterface, 'priceDate' | 'readout'> | null;
}

const EDGE_CLEARANCE = 8;
const INITIAL_WIDTH = 64;
const HALF = 0.5;

export const CurrencyMarketChartDateChip = ({ activeIndex, committedIndex, xs, chartWidth, point }: Props) => {
    const { formatMonthAndDayAndOptionalYear } = useFormatDate();
    const chipWidth = useSharedValue(INITIAL_WIDTH);
    const chipOpacity = useSharedValue(0);
    const lastIndex = useSharedValue(0);

    useAnimatedReaction(
        () => activeIndex.get(),
        (index, previousIndex) => {
            const isActive = index >= 0;
            const wasActive = (previousIndex ?? -1) >= 0;

            if (isActive) {
                lastIndex.set(index);
            }
            if (isActive !== wasActive) {
                chipOpacity.set(withTiming(isActive ? 1 : 0, { duration: MOTION_FAST_DURATION, easing: EASE_OUT }));
            }
        }
    );

    const animatedStyle = useAnimatedStyle(() => {
        const index = lastIndex.get();
        const width = chipWidth.get();
        const centred = (xs[index] ?? 0) - width * HALF;
        const maxLeft = Math.max(chartWidth - width - EDGE_CLEARANCE, EDGE_CLEARANCE);

        return { opacity: chipOpacity.get(), transform: [{ translateX: Math.min(Math.max(centred, EDGE_CLEARANCE), maxLeft) }] };
    });

    const readout = point?.readout;
    const dateLabel = isNotEmptyString(point?.priceDate) ? formatMonthAndDayAndOptionalYear(parseISO(point.priceDate)) : '';
    const label = isDefined(readout) ? `${readout.label} · ${readout.value}` : dateLabel;
    const maxWidth = Math.max(chartWidth - EDGE_CLEARANCE * 2, 0);

    const getCommittedStyle = (index: number): TextStyle => {
        const share = (xs[index] ?? 0) / Math.max(chartWidth, 1);

        return { opacity: index < 0 ? 0 : 1, left: EDGE_CLEARANCE + share * maxWidth, transform: [{ translateX: `${-share * 100}%` }] };
    };
    const style = [{ maxWidth }, isDefined(committedIndex) ? getCommittedStyle(committedIndex) : animatedStyle];

    const handleLayout = (event: LayoutChangeEvent) => void chipWidth.set(event.nativeEvent.layout.width);

    return (
        <Animated.Text
            pointerEvents="none"
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.6}
            maxFontSizeMultiplier={FOOTNOTE_MAX_FONT_SIZE_MULTIPLIER}
            className="absolute top-[2px] left-0 text-[12px] leading-[16px] font-medium text-secondary-foreground tabular-nums"
            style={style}
            onLayout={handleLayout}
        >
            {label}
        </Animated.Text>
    );
};
