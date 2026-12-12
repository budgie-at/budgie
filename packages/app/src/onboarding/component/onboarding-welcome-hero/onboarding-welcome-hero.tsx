import { Trans } from '@lingui/react/macro';
import { ReactNode } from 'react';
import { Text, View } from 'react-native';

import { BudgieLogo } from '../../../@generic/component/budgie-logo/budgie-logo';
import { INTRO_MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/intro-max-font-size-multiplier.constant';
import { OnboardingHeroStepScroll } from '../onboarding-hero-step-scroll/onboarding-hero-step-scroll';

interface Props {
    readonly title: string;
    readonly description: string;
    readonly caption: string;
    readonly total: string;
    readonly children: ReactNode;
}

export const OnboardingWelcomeHero = ({ title, description, caption, total, children }: Props) => (
    <OnboardingHeroStepScroll>
        <View className="w-full max-w-[440px] self-center gap-y-4xl">
            <View className="items-center gap-y-md">
                <View className="flex-row items-center gap-x-xs">
                    <BudgieLogo size={36} />
                    <Text className="text-primary text-[19px] font-semibold">
                        <Trans>Budgie</Trans>
                    </Text>
                </View>
                <Text
                    accessibilityRole="header"
                    maxFontSizeMultiplier={INTRO_MAX_FONT_SIZE_MULTIPLIER}
                    className="text-primary text-[32px] font-bold tracking-tight text-center"
                >
                    {title}
                </Text>
                <Text maxFontSizeMultiplier={INTRO_MAX_FONT_SIZE_MULTIPLIER} className="text-secondary-foreground text-[17px] text-center">
                    {description}
                </Text>
            </View>
            <View className="bg-surface-row rounded-3xl p-4xl gap-y-2xl">
                <View className="flex-row items-center justify-between flex-wrap gap-x-md">
                    <Text className="text-primary text-[15px] font-medium">{caption}</Text>
                    <Text className="text-secondary-foreground text-[13px]">
                        <Trans>Example</Trans>
                    </Text>
                </View>
                <Text
                    maxFontSizeMultiplier={INTRO_MAX_FONT_SIZE_MULTIPLIER}
                    className="text-primary text-[36px] tracking-tight font-bold tabular-nums"
                >
                    {total}
                </Text>
                {children}
            </View>
        </View>
    </OnboardingHeroStepScroll>
);
