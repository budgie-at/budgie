import { ReactNode } from 'react';
import { useWindowDimensions, View } from 'react-native';

import { ScreenChromeScrollView, useBottomChromeInset } from '@rnw-community/react-native-screen-chrome';

import { COMPACT_HEIGHT } from '../../constant/compact-height.constant';

interface Props {
    readonly children: ReactNode;
}

const CONTENT_CONTAINER_STYLE = { flexGrow: 1 };

export const OnboardingHeroStepScroll = ({ children }: Props) => {
    const { height } = useWindowDimensions();
    const { chromeHeight } = useBottomChromeInset();

    const contentStyle = { rowGap: height <= COMPACT_HEIGHT ? 16 : 28 };

    return (
        <ScreenChromeScrollView
            includeTopSafeArea={false}
            contentInsetBottom={Math.max(chromeHeight + 16, 20)}
            contentContainerStyle={CONTENT_CONTAINER_STYLE}
        >
            <View className="flex-1 justify-center px-5xl py-md" style={contentStyle}>
                {children}
            </View>
        </ScreenChromeScrollView>
    );
};
