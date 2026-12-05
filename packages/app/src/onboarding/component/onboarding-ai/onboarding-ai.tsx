import { UserIconNameEnum, logAndContinue } from '@budgie/contracts';
import { Trans, useLingui } from '@lingui/react/macro';
import * as Effect from 'effect/Effect';
import { useState } from 'react';
import { Text } from 'react-native';

import { GroupedListIcon } from '../../../@generic/component/grouped-list-icon/grouped-list-icon';
import { GroupedListRow } from '../../../@generic/component/grouped-list-row/grouped-list-row';
import { GroupedListSection } from '../../../@generic/component/grouped-list-section/grouped-list-section';
import { PillButton } from '../../../@generic/component/pill-button/pill-button';
import { FOOTNOTE_MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/footnote-max-font-size-multiplier.constant';
import { useFormatGigabytes } from '../../../@generic/hook/use-format-gigabytes.hook';
import { appRuntime } from '../../../@generic/runtime/app.runtime';
import { useAiDownloadPreflight } from '../../../ai/hook/use-ai-download-preflight.hook';
import { updateSettingsMutation } from '../../../settings/mutation/update-settings.mutation';
import { OnboardingStepEnum } from '../../enum/onboarding-step.enum';
import { useOnboardingFileState } from '../../hook/use-onboarding-file-state.hook';
import { useOnboardingNavigation } from '../../hook/use-onboarding-navigation.hook';
import { OnboardingStepIntro } from '../onboarding-step-intro/onboarding-step-intro';
import { OnboardingStepLayout } from '../onboarding-step-layout/onboarding-step-layout';
import { OnboardingStepScroll } from '../onboarding-step-scroll/onboarding-step-scroll';

import { OnboardingAiSelector } from './onboarding-ai.selector';

export const OnboardingAi = () => {
    const { t } = useLingui();

    const [isSaving, setIsSaving] = useState(false);

    const { state, detail, lock } = useOnboardingFileState();
    const { totalBytes, freeDiskBytes, missingBytes, hasEnoughSpace } = useAiDownloadPreflight();
    const formatGigabytes = useFormatGigabytes();
    const { completion } = useOnboardingNavigation();

    const finishWith = (isEnabled: boolean) => {
        setIsSaving(true);
        appRuntime.runFork(
            logAndContinue(
                updateSettingsMutation({
                    isAiEnabled: isEnabled,
                    isAiVoiceInputEnabled: isEnabled,
                    isAiSuggestionsEnabled: isEnabled,
                    isAiTranslationsEnabled: isEnabled,
                    isAiWifiOnly: true
                }).pipe(Effect.andThen(completion), Effect.ensuring(Effect.sync(() => void setIsSaving(false))))
            )
        );
    };

    const handleTurnOnPress = () => void finishWith(true);
    const handleNotNowPress = () => void finishWith(false);

    const totalSize = formatGigabytes(totalBytes);
    const freeSize = formatGigabytes(freeDiskBytes);
    const missingSize = formatGigabytes(missingBytes);
    const downloadCaption = hasEnoughSpace
        ? t`${totalSize} GB download · ${freeSize} GB free`
        : t`Needs ${missingSize} GB more free space first`;

    return (
        <OnboardingStepLayout
            step={OnboardingStepEnum.AI}
            fileState={state}
            fileDetail={detail}
            fileLock={lock}
            footer={
                <>
                    <Text
                        maxFontSizeMultiplier={FOOTNOTE_MAX_FONT_SIZE_MULTIPLIER}
                        className="text-primary/70 text-center text-[13px] leading-[18px] font-medium"
                    >
                        {downloadCaption}
                    </Text>
                    <PillButton
                        testID={OnboardingAiSelector.TurnOnButton}
                        label={t`Turn on (Wi-Fi only)`}
                        variant="secondary"
                        isDisabled={!hasEnoughSpace}
                        isLoading={isSaving}
                        onPress={handleTurnOnPress}
                    />
                    <PillButton
                        testID={OnboardingAiSelector.NoThanksButton}
                        label={t`Not now`}
                        variant="secondary"
                        isDisabled={isSaving}
                        onPress={handleNotNowPress}
                    />
                    <Text
                        maxFontSizeMultiplier={FOOTNOTE_MAX_FONT_SIZE_MULTIPLIER}
                        className="text-secondary-foreground text-center text-[13px] leading-[18px]"
                    >
                        <Trans>You can turn this on later in Settings.</Trans>
                    </Text>
                </>
            }
        >
            <OnboardingStepScroll>
                <OnboardingStepIntro
                    icon={UserIconNameEnum.Sparkles}
                    title={t`Help sorting your expenses?`}
                    description={t`Runs on this phone. Nothing it reads is sent anywhere.`}
                />

                <GroupedListSection title={t`What it does`}>
                    <GroupedListRow
                        left={<GroupedListIcon icon={UserIconNameEnum.Tags} />}
                        title={t`Sorts transactions into categories and suggests tags`}
                    />
                    <GroupedListRow left={<GroupedListIcon icon={UserIconNameEnum.Mic} />} title={t`Turns a voice note into an expense`} />
                </GroupedListSection>
            </OnboardingStepScroll>
        </OnboardingStepLayout>
    );
};
