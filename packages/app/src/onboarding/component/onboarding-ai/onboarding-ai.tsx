import { UserIconNameEnum, logAndContinue } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import * as Effect from 'effect/Effect';
import { useState } from 'react';

import { GroupedListIcon } from '../../../@generic/component/grouped-list-icon/grouped-list-icon';
import { GroupedListRow } from '../../../@generic/component/grouped-list-row/grouped-list-row';
import { GroupedListSection } from '../../../@generic/component/grouped-list-section/grouped-list-section';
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
        ? t`Downloads ${totalSize} GB of AI models over Wi‑Fi. You can turn this on later in Settings.`
        : t`Needs ${missingSize} GB more free space first. You can turn this on later in Settings.`;

    return (
        <OnboardingStepLayout
            step={OnboardingStepEnum.AI}
            fileState={state}
            fileDetail={detail}
            fileLock={lock}
            footer={
                <OnboardingAiActions
                    caption={downloadCaption}
                    hasEnoughSpace={hasEnoughSpace}
                    isSaving={isSaving}
                    onTurnOn={handleTurnOnPress}
                    onNotNow={handleNotNowPress}
                />
            }
        >
            <OnboardingStepScroll>
                <OnboardingStepIntro
                    icon={UserIconNameEnum.Sparkles}
                    title={t`Want help sorting your expenses?`}
                    description={t`Budgie downloads private AI models that run only on this phone. Nothing they read is sent anywhere.`}
                />

                <GroupedListSection>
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
