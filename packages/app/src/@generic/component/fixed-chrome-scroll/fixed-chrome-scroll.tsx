import { View } from 'react-native';

import { useBottomChromeInset, useScreenChrome } from '@rnw-community/react-native-screen-chrome';

import { FOOTER_CONTENT_CLEARANCE } from '../../constant/footer-content-clearance.constant';
import { ChromeKeyboardScrollView } from '../chrome-keyboard-scroll-view/chrome-keyboard-scroll-view';

import type { ReactNode, Ref } from 'react';
import type { KeyboardAwareScrollViewRef } from 'react-native-keyboard-controller';

interface Props {
    readonly children: ReactNode;
    readonly testID?: string;
    readonly footerHeight?: number;
    readonly ref?: Ref<KeyboardAwareScrollViewRef>;
}

const FOCUSED_FIELD_CLEARANCE = 24;

export const FixedChromeScroll = ({ children, testID, footerHeight = 0, ref }: Props) => {
    const { chromeHeight } = useBottomChromeInset();
    const { config } = useScreenChrome();
    const contentInsetBottom = Math.max(chromeHeight, footerHeight) + FOOTER_CONTENT_CLEARANCE;
    const bottomOffset = contentInsetBottom + FOCUSED_FIELD_CLEARANCE;

    return (
        <ChromeKeyboardScrollView
            ref={ref}
            contentInsetTop={config.headerHeight}
            contentInsetBottom={contentInsetBottom}
            bottomOffset={bottomOffset}
            showsVerticalScrollIndicator={false}
            testID={testID}
        >
            <View className="gap-y-[32px] px-5xl pt-xl">{children}</View>
        </ChromeKeyboardScrollView>
    );
};
