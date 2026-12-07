import { ReactNode } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import Animated from 'react-native-reanimated';

import { useBottomChromeInset, useScreenChromeScrollProps } from '@rnw-community/react-native-screen-chrome';

import { FOOTER_CONTENT_CLEARANCE } from '../../../@generic/constant/footer-content-clearance.constant';
import { MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/max-font-size-multiplier.constant';
import { COMPACT_HEIGHT } from '../../constant/compact-height.constant';

interface Props {
    readonly children: ReactNode;
}

const KEYBOARD_BAR_HEIGHT = 60;
const FOCUSED_FIELD_CLEARANCE = 24;
const STACKED_NEXT_ROW_CLEARANCE = 112;

const AnimatedKeyboardAwareScrollView = Animated.createAnimatedComponent(KeyboardAwareScrollView);

export const OnboardingStepScroll = ({ children }: Props) => {
    const { height, fontScale } = useWindowDimensions();
    const { chromeHeight, inset } = useBottomChromeInset();
    const scrollProps = useScreenChromeScrollProps({
        includeTopSafeArea: false,
        contentInsetBottom: chromeHeight + FOOTER_CONTENT_CLEARANCE
    });

    const nextRowClearance = fontScale > MAX_FONT_SIZE_MULTIPLIER ? STACKED_NEXT_ROW_CLEARANCE : 0;
    const bottomOffset = Math.max(inset, KEYBOARD_BAR_HEIGHT) + FOCUSED_FIELD_CLEARANCE + nextRowClearance;
    const contentStyle = { rowGap: height <= COMPACT_HEIGHT ? 16 : 28 };

    return (
        <AnimatedKeyboardAwareScrollView
            {...scrollProps}
            bottomOffset={bottomOffset}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
        >
            <View className="px-5xl pt-md" style={contentStyle}>
                {children}
            </View>
        </AnimatedKeyboardAwareScrollView>
    );
};
