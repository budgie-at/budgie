import { BottomChromeInsetProvider, ScreenChromeFrame } from '@rnw-community/react-native-screen-chrome';
import { isDefined } from '@rnw-community/shared';

import { FIXED_TITLE_CHROME_CONFIG } from '../../constant/fixed-title-chrome-config.constant';
import { ScreenChromeThemeProvider } from '../../provider/screen-chrome-theme.provider';
import { FixedChromeHeader } from '../fixed-chrome-header/fixed-chrome-header';
import { FixedChromeScroll } from '../fixed-chrome-scroll/fixed-chrome-scroll';
import { StickyFooterBand } from '../sticky-footer-band/sticky-footer-band';

import type { ReactNode, Ref } from 'react';
import type { KeyboardAwareScrollViewRef } from 'react-native-keyboard-controller';

interface Props {
    readonly title: string;
    readonly leading?: ReactNode;
    readonly footer?: ReactNode;
    readonly children: ReactNode;
    readonly testID?: string;
    readonly scrollRef?: Ref<KeyboardAwareScrollViewRef>;
}

export const FixedChromePage = ({ title, leading, footer, children, testID, scrollRef }: Props) => (
    <ScreenChromeThemeProvider config={FIXED_TITLE_CHROME_CONFIG}>
        <BottomChromeInsetProvider>
            <ScreenChromeFrame>
                <FixedChromeScroll testID={testID} ref={scrollRef}>
                    {children}
                </FixedChromeScroll>
                <FixedChromeHeader title={title} leading={leading} />
                {isDefined(footer) ? <StickyFooterBand>{footer}</StickyFooterBand> : null}
            </ScreenChromeFrame>
        </BottomChromeInsetProvider>
    </ScreenChromeThemeProvider>
);
