import { ReactNode } from 'react';
import { View } from 'react-native';

import { ScreenChromeScrollView, useBottomChromeInset } from '@rnw-community/react-native-screen-chrome';

import { FOOTER_CONTENT_CLEARANCE } from '../../../@generic/constant/footer-content-clearance.constant';
interface Props {
    readonly children: ReactNode;
}

const CONTENT_CONTAINER_STYLE = { flexGrow: 1 };

export const OnboardingHeroStepScroll = ({ children }: Props) => {
    const { chromeHeight } = useBottomChromeInset();
    const contentInsetBottom = chromeHeight + FOOTER_CONTENT_CLEARANCE;

    return (
        <ScreenChromeScrollView
            includeTopSafeArea={false}
            contentInsetBottom={contentInsetBottom}
            contentContainerStyle={CONTENT_CONTAINER_STYLE}
        >
            <View className="flex-1 justify-center px-5xl py-md">{children}</View>
        </ScreenChromeScrollView>
    );
};
