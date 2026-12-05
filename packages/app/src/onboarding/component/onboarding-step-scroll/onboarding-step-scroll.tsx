import { ReactNode } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import Animated from 'react-native-reanimated';

import { useBottomChromeInset, useScreenChromeScrollProps } from '@rnw-community/react-native-screen-chrome';

import { COMPACT_HEIGHT } from '../../constant/compact-height.constant';

interface Props {
    readonly children: ReactNode;
}

const CONTENT_CONTAINER_STYLE = { flexGrow: 1 } as const;

const AnimatedKeyboardAwareScrollView = Animated.createAnimatedComponent(KeyboardAwareScrollView);

export const OnboardingStepScroll = ({ children }: Props) => {
    const { height } = useWindowDimensions();
    const { chromeHeight, inset } = useBottomChromeInset();
    const scrollProps = useScreenChromeScrollProps({
        includeTopSafeArea: false,
        contentInsetBottom: Math.max(chromeHeight + 16, 20),
        contentContainerStyle: CONTENT_CONTAINER_STYLE
    });

    const bottomOffset = inset + 16;
    const contentStyle = { rowGap: height <= COMPACT_HEIGHT ? 16 : 28 };

    return (
        <AnimatedKeyboardAwareScrollView
            {...scrollProps}
            bottomOffset={bottomOffset}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
        >
            <View className="flex-1 justify-center px-5xl pt-md" style={contentStyle}>
                {children}
            </View>
        </AnimatedKeyboardAwareScrollView>
    );
};
