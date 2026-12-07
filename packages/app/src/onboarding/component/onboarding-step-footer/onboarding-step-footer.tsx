import { ReactNode } from 'react';
import { View } from 'react-native';
import { useKeyboardState, useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';

import { ScreenChromeFooter } from '@rnw-community/react-native-screen-chrome';

import { cn } from '../../../@generic/utils/cn.util';

interface Props {
    readonly children: ReactNode;
}

const IN_FLOW_STYLE = { position: 'relative' } as const;
const HIDDEN_EDGE_FADE_PROPS = { style: { display: 'none' } } as const;

export const OnboardingStepFooter = ({ children }: Props) => {
    const isKeyboardVisible = useKeyboardState(state => state.isVisible);
    const { height } = useReanimatedKeyboardAnimation();
    const keyboardStyle = useAnimatedStyle(() => ({ transform: [{ translateY: height.value }] }));

    const paddingClassName = isKeyboardVisible ? 'pt-sm pb-sm' : 'pt-lg pb-safe-offset-[8px]';
    const surfaceClassName = isKeyboardVisible
        ? 'bg-transaction-detail-bar border-transaction-detail-bar-separator'
        : 'bg-surface border-surface-separator';

    return (
        <Animated.View className="absolute inset-x-0 bottom-0" style={keyboardStyle} pointerEvents="box-none">
            <ScreenChromeFooter
                includeBottomSafeArea={false}
                style={IN_FLOW_STYLE}
                {...(isKeyboardVisible && { edgeFadeProps: HIDDEN_EDGE_FADE_PROPS })}
            >
                <View className={cn('w-full border-t-hairline', surfaceClassName)}>
                    <View className={cn('gap-y-md px-5xl', paddingClassName)}>{children}</View>
                    {isKeyboardVisible ? (
                        <View className="absolute inset-x-0 top-full h-[48px] bg-transaction-detail-bar" pointerEvents="none" />
                    ) : null}
                </View>
            </ScreenChromeFooter>
        </Animated.View>
    );
};
