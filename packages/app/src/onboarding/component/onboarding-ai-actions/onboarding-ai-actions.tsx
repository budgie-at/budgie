import { useLingui } from '@lingui/react/macro';
import { Text, View } from 'react-native';

import { PillButton } from '../../../@generic/component/pill-button/pill-button';
import { FOOTNOTE_MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/footnote-max-font-size-multiplier.constant';
import { OnboardingAiSelector } from '../onboarding-ai/onboarding-ai.selector';

interface Props {
    readonly caption: string;
    readonly hasEnoughSpace: boolean;
    readonly isSaving: boolean;
    readonly onTurnOn: () => void;
    readonly onNotNow: () => void;
}

export const OnboardingAiActions = ({ caption, hasEnoughSpace, isSaving, onTurnOn, onNotNow }: Props) => {
    const { t } = useLingui();

    return (
        <View className="gap-y-md">
            <Text
                maxFontSizeMultiplier={FOOTNOTE_MAX_FONT_SIZE_MULTIPLIER}
                className="text-secondary-foreground text-[13px] leading-[18px]"
            >
                {caption}
            </Text>
            <PillButton
                testID={OnboardingAiSelector.NoThanksButton}
                label={t`Continue without AI`}
                variant="primary"
                isDisabled={isSaving}
                onPress={onNotNow}
            />
            <PillButton
                testID={OnboardingAiSelector.TurnOnButton}
                label={t`Turn on AI`}
                variant="quiet"
                isDisabled={!hasEnoughSpace}
                isLoading={isSaving}
                onPress={onTurnOn}
            />
        </View>
    );
};
