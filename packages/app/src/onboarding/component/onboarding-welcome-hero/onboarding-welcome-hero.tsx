import { Trans } from '@lingui/react/macro';
import { Text, View } from 'react-native';

import { BudgieLogo } from '../../../@generic/component/budgie-logo/budgie-logo';
import { INTRO_MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/intro-max-font-size-multiplier.constant';

export const OnboardingWelcomeHero = () => (
    <View className="items-center gap-y-xs">
        <BudgieLogo size={72} />
        <View className="items-center gap-y-lg">
            <Text
                maxFontSizeMultiplier={INTRO_MAX_FONT_SIZE_MULTIPLIER}
                className="text-primary text-[48px] font-bold tracking-tight text-center"
            >
                <Trans>Budgie</Trans>
            </Text>
            <View className="items-center">
                <Text maxFontSizeMultiplier={INTRO_MAX_FONT_SIZE_MULTIPLIER} className="text-primary text-lg font-medium text-center">
                    <Trans>Track income and expenses manually.</Trans>
                </Text>
                <Text maxFontSizeMultiplier={INTRO_MAX_FONT_SIZE_MULTIPLIER} className="text-secondary-foreground text-lg text-center">
                    <Trans>Connect a bank later if you like.</Trans>
                </Text>
            </View>
        </View>
    </View>
);
