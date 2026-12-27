import Animated, { Extrapolation, interpolate, useAnimatedStyle, useSharedValue } from 'react-native-reanimated';

import { useScreenChromeScrollY } from '@rnw-community/react-native-screen-chrome';

import type { ReactNode } from 'react';
import type { LayoutChangeEvent } from 'react-native';

interface Props {
    readonly children: ReactNode;
    readonly className?: string;
    readonly onLayout?: (event: LayoutChangeEvent) => void;
}

const FADE_LEAD = 16;
const SCREEN_READER_VISIBLE_OPACITY = 0.02;

export const HeaderHandoffFade = ({ children, className, onLayout }: Props) => {
    const scrollY = useScreenChromeScrollY();
    const line = useSharedValue({ top: Number.MAX_SAFE_INTEGER, height: 0 });
    const fadeStyle = useAnimatedStyle(() => {
        const { top, height } = line.get();

        return {
            opacity: interpolate(
                scrollY.get(),
                [Math.max(0, top - FADE_LEAD), top + height / 2],
                [1, SCREEN_READER_VISIBLE_OPACITY],
                Extrapolation.CLAMP
            )
        };
    });

    const handleLayout = (event: LayoutChangeEvent) => {
        line.set({ top: event.nativeEvent.layout.y, height: event.nativeEvent.layout.height });
        onLayout?.(event);
    };

    return (
        <Animated.View className={className} style={fadeStyle} onLayout={handleLayout}>
            {children}
        </Animated.View>
    );
};
