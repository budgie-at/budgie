import { useRouter } from 'expo-router';
import { View } from 'react-native';

import { BottomChromeInsetProvider, ScreenChromeFrame, ScreenChromeHeader } from '@rnw-community/react-native-screen-chrome';

import { GoBackButton } from '../../../@generic/component/go-back-button/go-back-button';
import { ScreenHeaderBackdrop } from '../../../@generic/component/screen-header-backdrop/screen-header-backdrop';
import { FIXED_TITLE_CHROME_CONFIG } from '../../../@generic/constant/fixed-title-chrome-config.constant';
import { ScreenChromeStickyHeadersProvider } from '../../../@generic/provider/screen-chrome-sticky-headers.provider';
import { ScreenChromeThemeProvider } from '../../../@generic/provider/screen-chrome-theme.provider';

import type { ReactNode } from 'react';

interface Props {
    readonly children: ReactNode;
    readonly title: ReactNode;
}

export const CategorizeInboxScreenChrome = ({ children, title }: Props) => {
    const router = useRouter();

    const handleGoBack = () => void router.back();

    return (
        <ScreenChromeThemeProvider config={FIXED_TITLE_CHROME_CONFIG}>
            <ScreenChromeStickyHeadersProvider>
                <BottomChromeInsetProvider>
                    <ScreenChromeFrame>
                        {children}

                        <ScreenHeaderBackdrop />

                        <ScreenChromeHeader>
                            <View className="absolute inset-0 items-center justify-center px-[72px]" pointerEvents="none">
                                {title}
                            </View>
                            <GoBackButton onPress={handleGoBack} />
                        </ScreenChromeHeader>
                    </ScreenChromeFrame>
                </BottomChromeInsetProvider>
            </ScreenChromeStickyHeadersProvider>
        </ScreenChromeThemeProvider>
    );
};
