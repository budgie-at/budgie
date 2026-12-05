import { UserIconNameEnum, logAndContinue } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import * as Effect from 'effect/Effect';
import { useState } from 'react';

import { GroupedListIcon } from '../../../@generic/component/grouped-list-icon/grouped-list-icon';
import { GroupedListRow } from '../../../@generic/component/grouped-list-row/grouped-list-row';
import { GroupedListSection } from '../../../@generic/component/grouped-list-section/grouped-list-section';
import { PillButton } from '../../../@generic/component/pill-button/pill-button';
import { NetworkTypeEnum } from '../../../@generic/enum/network-type.enum';
import { useFormatGigabytes } from '../../../@generic/hook/use-format-gigabytes.hook';
import { appRuntime } from '../../../@generic/runtime/app.runtime';
import { useAiDownloadPreflight } from '../../../ai/hook/use-ai-download-preflight.hook';
import { updateSettingsMutation } from '../../../settings/mutation/update-settings.mutation';
import { OnboardingStepEnum } from '../../enum/onboarding-step.enum';
import { useOnboardingFileState } from '../../hook/use-onboarding-file-state.hook';
import { useOnboardingNavigation } from '../../hook/use-onboarding-navigation.hook';
import { OnboardingStepIntro } from '../onboarding-step-intro/onboarding-step-intro';
import { OnboardingStepLayout } from '../onboarding-step-layout/onboarding-step-layout';

import { OnboardingAiSelector } from './onboarding-ai.selector';

// eslint-disable-next-line max-statements -- Form orchestration component with multiple hooks and handlers
export const OnboardingAi = () => {
    const { t } = useLingui();

    const [isSaving, setIsSaving] = useState(false);

    const { state, lock } = useOnboardingFileState();
    const { totalBytes, networkType, freeDiskBytes, missingBytes, hasEnoughSpace } = useAiDownloadPreflight();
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
    const downloadTiming =
        networkType === NetworkTypeEnum.WIFI
            ? t`Downloads now over Wi-Fi while you use Budgie`
            : t`Waits for Wi-Fi, then downloads while you use Budgie`;
    const downloadSize = t`${totalSize} GB, ${freeSize} GB free on this phone`;
    const downloadFooter = hasEnoughSpace
        ? t`Mobile data is never used unless you allow it. Turn AI on or off any time in Settings.`
        : t`This phone needs ${missingSize} GB more free space first. Your money data isn’t affected.`;

    return (
        <OnboardingStepLayout
            step={OnboardingStepEnum.AI}
            fileState={state}
            fileLock={lock}
            footer={
                <>
                    <PillButton
                        testID={OnboardingAiSelector.TurnOnButton}
                        label={t`Turn on`}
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
                </>
            }
        >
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

            <GroupedListSection title={t`What it needs`} footer={downloadFooter}>
                <GroupedListRow left={<GroupedListIcon icon={UserIconNameEnum.Wifi} />} title={downloadTiming} />
                <GroupedListRow
                    left={<GroupedListIcon icon={UserIconNameEnum.HardDrive} />}
                    title={t`On-device model`}
                    subtitle={downloadSize}
                />
            </GroupedListSection>
        </OnboardingStepLayout>
    );
};
