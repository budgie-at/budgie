import { Text, View } from 'react-native';

import { BottomChromeInsetProvider, ScreenChromeFrame } from '@rnw-community/react-native-screen-chrome';
import { isDefined, isNotEmptyString } from '@rnw-community/shared';

import { FixedChromeHeader } from '../../../@generic/component/fixed-chrome-header/fixed-chrome-header';
import { FixedChromeScroll } from '../../../@generic/component/fixed-chrome-scroll/fixed-chrome-scroll';
import { GoBackButton } from '../../../@generic/component/go-back-button/go-back-button';
import { GroupedSurface } from '../../../@generic/component/grouped-surface/grouped-surface';
import { StickyFooterBand } from '../../../@generic/component/sticky-footer-band/sticky-footer-band';
import { INTRO_MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/intro-max-font-size-multiplier.constant';
import { ScreenChromeThemeProvider } from '../../../@generic/provider/screen-chrome-theme.provider';

import type { ReactNode, Ref } from 'react';
import type { KeyboardAwareScrollViewRef } from 'react-native-keyboard-controller';

interface Props {
    readonly title: string;
    readonly description?: string;
    readonly onGoBack: () => void;
    readonly footerButton: ReactNode;
    readonly testID?: string;
    readonly scrollRef?: Ref<KeyboardAwareScrollViewRef>;
    readonly children: ReactNode;
}

export const SyncSetupPage = ({ title, description, onGoBack, footerButton, testID, scrollRef, children }: Props) => (
    <GroupedSurface>
        <ScreenChromeThemeProvider>
            <BottomChromeInsetProvider>
                <ScreenChromeFrame>
                    <FixedChromeScroll testID={testID} ref={scrollRef}>
                        {isNotEmptyString(description) ? (
                            <Text
                                maxFontSizeMultiplier={INTRO_MAX_FONT_SIZE_MULTIPLIER}
                                className="text-secondary-foreground px-3xl text-[15px] leading-[20px]"
                            >
                                {description}
                            </Text>
                        ) : null}
                        {children}
                    </FixedChromeScroll>
                    <FixedChromeHeader title={title} leading={<GoBackButton onPress={onGoBack} />} />
                    {isDefined(footerButton) ? (
                        <StickyFooterBand>
                            <View className="border-t-hairline border-surface-separator bg-surface px-5xl pt-lg">
                                <View className="absolute inset-x-0 top-full h-[64px] bg-surface" pointerEvents="none" />
                                {footerButton}
                            </View>
                        </StickyFooterBand>
                    ) : null}
                </ScreenChromeFrame>
            </BottomChromeInsetProvider>
        </ScreenChromeThemeProvider>
    </GroupedSurface>
);
