import { UserIconNameEnum, logAndContinue } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import * as Effect from 'effect/Effect';
import { useState } from 'react';
import { useWindowDimensions } from 'react-native';

import { GroupedListIcon } from '../../../@generic/component/grouped-list-icon/grouped-list-icon';
import { GroupedListRow } from '../../../@generic/component/grouped-list-row/grouped-list-row';
import { GroupedListSection } from '../../../@generic/component/grouped-list-section/grouped-list-section';
import { MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/max-font-size-multiplier.constant';
import { useFormatGigabytes } from '../../../@generic/hook/use-format-gigabytes.hook';
import { appRuntime } from '../../../@generic/runtime/app.runtime';
import { useAiDownloadPreflight } from '../../../ai/hook/use-ai-download-preflight.hook';
import { updateSettingsMutation } from '../../../settings/mutation/update-settings.mutation';
import { OnboardingStepEnum } from '../../enum/onboarding-step.enum';
import { useOnboardingFileState } from '../../hook/use-onboarding-file-state.hook';
import { useOnboardingNavigation } from '../../hook/use-onboarding-navigation.hook';
import { OnboardingAiActions } from '../onboarding-ai-actions/onboarding-ai-actions';
import { OnboardingStepIntro } from '../onboarding-step-intro/onboarding-step-intro';
import { OnboardingStepLayout } from '../onboarding-step-layout/onboarding-step-layout';
import { OnboardingStepScroll } from '../onboarding-step-scroll/onboarding-step-scroll';

export const OnboardingAi = () => {
    const { t } = useLingui();

    const [isSaving, setIsSaving] = useState(false);

    const { state, detail, lock } = useOnboardingFileState();
    const { totalBytes, missingBytes, hasEnoughSpace } = useAiDownloadPreflight();
    const formatGigabytes = useFormatGigabytes();
    const { completion } = useOnboardingNavigation();
    const isActionsInFlow = useWindowDimensions().fontScale > MAX_FONT_SIZE_MULTIPLIER;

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
    const missingSize = formatGigabytes(missingBytes);
    const downloadCaption = hasEnoughSpace
        ? t`On-device model · ${totalSize} GB · Wi‑Fi only`
        : t`Needs ${missingSize} GB more free space first`;

    const actions = (
        <OnboardingAiActions
            caption={downloadCaption}
            hasEnoughSpace={hasEnoughSpace}
            isSaving={isSaving}
            onTurnOn={handleTurnOnPress}
            onNotNow={handleNotNowPress}
        />
    );

    return (
        <OnboardingStepLayout
            step={OnboardingStepEnum.AI}
            fileState={state}
            fileDetail={detail}
            fileLock={lock}
            {...(!isActionsInFlow && { footer: actions })}
        >
            <OnboardingStepScroll>
                <OnboardingStepIntro
                    icon={UserIconNameEnum.Sparkles}
                    title={t`Want help sorting your expenses?`}
                    description={t`Runs on this phone. Nothing it reads is sent anywhere.`}
                />

                <GroupedListSection title={t`What it does`}>
                    <GroupedListRow
                        left={<GroupedListIcon icon={UserIconNameEnum.Tags} />}
                        title={t`Sorts transactions into categories and suggests tags`}
                    />
                    <GroupedListRow left={<GroupedListIcon icon={UserIconNameEnum.Mic} />} title={t`Turns a voice note into an expense`} />
                </GroupedListSection>

                {isActionsInFlow ? actions : null}
            </OnboardingStepScroll>
        </OnboardingStepLayout>
    );
};
