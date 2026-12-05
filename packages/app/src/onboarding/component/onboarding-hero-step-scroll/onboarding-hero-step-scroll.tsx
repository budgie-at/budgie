import { ReactNode } from 'react';
import { View } from 'react-native';

import { ScreenChromeScrollView, useBottomChromeInset } from '@rnw-community/react-native-screen-chrome';

interface Props {
    readonly children: ReactNode;
}

const CONTENT_CONTAINER_STYLE = { flexGrow: 1 };

export const OnboardingHeroStepScroll = ({ children }: Props) => {
    const { chromeHeight } = useBottomChromeInset();

    return (
        <ScreenChromeScrollView
            includeTopSafeArea={false}
            contentInsetBottom={Math.max(chromeHeight + 16, 20)}
            contentContainerStyle={CONTENT_CONTAINER_STYLE}
        >
            <View className="flex-1 justify-center px-5xl py-md">{children}</View>
        </ScreenChromeScrollView>
    );
};
