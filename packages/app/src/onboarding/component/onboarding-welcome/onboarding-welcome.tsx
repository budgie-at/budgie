import { View, useWindowDimensions } from 'react-native';

import { BottomChromeInsetProvider, ScreenChromeFrame } from '@rnw-community/react-native-screen-chrome';

import { GroupedSurface } from '../../../@generic/component/grouped-surface/grouped-surface';
import { ScreenChromeThemeProvider } from '../../../@generic/provider/screen-chrome-theme.provider';
import { OnboardingStepEnum } from '../../enum/onboarding-step.enum';
import { useOnboardingNavigation } from '../../hook/use-onboarding-navigation.hook';
import { OnboardingHeroStepScroll } from '../onboarding-hero-step-scroll/onboarding-hero-step-scroll';
import { OnboardingStepFooter } from '../onboarding-step-footer/onboarding-step-footer';
import { OnboardingWelcomeActions } from '../onboarding-welcome-actions/onboarding-welcome-actions';
import { OnboardingWelcomeHero } from '../onboarding-welcome-hero/onboarding-welcome-hero';

import { OnboardingWelcomeSelector } from './onboarding-welcome.selector';

const WELCOME_INLINE_FONT_SCALE_LIMIT = 1.2;

export const OnboardingWelcome = () => {
    const { fontScale } = useWindowDimensions();
    const { goToStep } = useOnboardingNavigation();
    const handleStartPress = () => void goToStep(OnboardingStepEnum.KEY);
    const actions = <OnboardingWelcomeActions onStart={handleStartPress} />;
    const isFooterPinned = fontScale > WELCOME_INLINE_FONT_SCALE_LIMIT;

    return (
        <GroupedSurface testID={OnboardingWelcomeSelector.Root}>
            <ScreenChromeThemeProvider>
                <BottomChromeInsetProvider>
                    <ScreenChromeFrame>
                        <View className="flex-1 pt-safe">
                            <OnboardingHeroStepScroll>
                                <OnboardingWelcomeHero />
                                {isFooterPinned ? null : actions}
                            </OnboardingHeroStepScroll>
                        </View>
                        {isFooterPinned ? <OnboardingStepFooter>{actions}</OnboardingStepFooter> : null}
                    </ScreenChromeFrame>
                </BottomChromeInsetProvider>
            </ScreenChromeThemeProvider>
        </GroupedSurface>
    );
};
