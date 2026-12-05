import { Trans, useLingui } from '@lingui/react/macro';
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
                className="text-secondary-foreground text-center text-[13px] leading-[18px]"
            >
                <Text className="text-primary/70 font-medium">{caption}</Text>
                {'\n'}
                <Trans>You can turn this on later in Settings.</Trans>
            </Text>
            <PillButton
                testID={OnboardingAiSelector.TurnOnButton}
                label={t`Turn on`}
                variant="tonal"
                isDisabled={!hasEnoughSpace}
                isLoading={isSaving}
                onPress={onTurnOn}
            />
            <PillButton
                testID={OnboardingAiSelector.NoThanksButton}
                label={t`Not now`}
                variant="quiet"
                isDisabled={isSaving}
                onPress={onNotNow}
            />
        </View>
    );
};
