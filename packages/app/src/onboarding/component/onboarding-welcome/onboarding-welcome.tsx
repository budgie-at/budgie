import { BottomChromeInsetProvider, ScreenChromeFrame } from '@rnw-community/react-native-screen-chrome';

import { GroupedSurface } from '../../../@generic/component/grouped-surface/grouped-surface';
import { ScreenChromeThemeProvider } from '../../../@generic/provider/screen-chrome-theme.provider';
import { OnboardingWelcomeTour } from '../onboarding-welcome-tour/onboarding-welcome-tour';

import { OnboardingWelcomeSelector } from './onboarding-welcome.selector';

export const OnboardingWelcome = () => (
    <GroupedSurface testID={OnboardingWelcomeSelector.Root}>
        <ScreenChromeThemeProvider>
            <BottomChromeInsetProvider>
                <ScreenChromeFrame>
                    <OnboardingWelcomeTour />
                </ScreenChromeFrame>
            </BottomChromeInsetProvider>
        </ScreenChromeThemeProvider>
    </GroupedSurface>
);
