import { useAnimatedProps } from 'react-native-reanimated';
import { ClipPath } from 'react-native-svg';

import { isDefined } from '@rnw-community/shared';

import { AnimatedSvgRect } from '../../../@generic/component/animated-svg-rect/animated-svg-rect';

import type { SharedValue } from 'react-native-reanimated';

interface Props {
    readonly pastClipID: string;
    readonly futureClipID: string;
    readonly activeIndex: SharedValue<number>;
    readonly committedIndex: number | null;
    readonly xs: readonly number[];
    readonly width: number;
    readonly height: number;
}

export const CurrencyMarketChartScrubClip = ({ pastClipID, futureClipID, activeIndex, committedIndex, xs, width, height }: Props) => {
    const getPastProps = (index: number) => {
        'worklet';

        return { width: index < 0 ? width : (xs[index] ?? width) };
    };
    const getFutureProps = (index: number) => {
        'worklet';

        const cursorX = index < 0 ? width : (xs[index] ?? width);

        return { x: cursorX, width: Math.max(width - cursorX, 0) };
    };
    const animatedPastProps = useAnimatedProps(() => getPastProps(activeIndex.get()));
    const animatedFutureProps = useAnimatedProps(() => getFutureProps(activeIndex.get()));
    const pastProps = isDefined(committedIndex) ? getPastProps(committedIndex) : { animatedProps: animatedPastProps };
    const futureProps = isDefined(committedIndex) ? getFutureProps(committedIndex) : { animatedProps: animatedFutureProps };

    return (
        <>
            <ClipPath id={pastClipID}>
                <AnimatedSvgRect x={0} y={0} height={height} {...pastProps} />
            </ClipPath>
            <ClipPath id={futureClipID}>
                <AnimatedSvgRect y={0} height={height} {...futureProps} />
            </ClipPath>
        </>
    );
};
