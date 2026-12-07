import { AiLanguageModelEnum, UserIconNameEnum, logAndContinue } from '@budgie/contracts';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';
import * as Effect from 'effect/Effect';
import { useState } from 'react';

import { GroupedListIcon } from '../../../@generic/component/grouped-list-icon/grouped-list-icon';
import { GroupedListRow } from '../../../@generic/component/grouped-list-row/grouped-list-row';
import { GroupedListSection } from '../../../@generic/component/grouped-list-section/grouped-list-section';
import { useFormatGigabytes } from '../../../@generic/hook/use-format-gigabytes.hook';
import { appRuntime } from '../../../@generic/runtime/app.runtime';
import { useAiDownloadPreflight } from '../../../ai/hook/use-ai-download-preflight.hook';
import { getEnabledAiSubsystems } from '../../../ai/utils/get-enabled-ai-subsystems.util';
import { financeChatAppleAvailabilityAtom } from '../../../finance-chat/constant/finance-chat-apple-availability-atom.constant';
import { financeChatRecommendedModelAtom } from '../../../finance-chat/constant/finance-chat-recommended-model-atom.constant';
import { isFinanceChatAppleOffered } from '../../../finance-chat/utils/is-finance-chat-apple-offered.util';
import { updateSettingsMutation } from '../../../settings/mutation/update-settings.mutation';
import { OnboardingStepEnum } from '../../enum/onboarding-step.enum';
import { useOnboardingFileState } from '../../hook/use-onboarding-file-state.hook';
import { useOnboardingNavigation } from '../../hook/use-onboarding-navigation.hook';
import { getOnboardingAiSettings } from '../../utils/get-onboarding-ai-settings.util';
import { OnboardingAiActions } from '../onboarding-ai-actions/onboarding-ai-actions';
import { OnboardingAiModelRow } from '../onboarding-ai-model-row/onboarding-ai-model-row';
import { OnboardingStepIntro } from '../onboarding-step-intro/onboarding-step-intro';
import { OnboardingStepLayout } from '../onboarding-step-layout/onboarding-step-layout';
import { OnboardingStepScroll } from '../onboarding-step-scroll/onboarding-step-scroll';

// eslint-disable-next-line max-lines-per-function, max-statements -- Form orchestration component with multiple hooks and handlers
export const OnboardingAi = () => {
    const { t } = useLingui();

    const [isSaving, setIsSaving] = useState(false);
    const [pickedModel, setPickedModel] = useState<AiLanguageModelEnum | null>(null);
    const recommendedModel = useAtomValue(financeChatRecommendedModelAtom);
    const model = pickedModel ?? recommendedModel;
    const appleAvailability = useAtomValue(financeChatAppleAvailabilityAtom);
    const isAppleOffered = isFinanceChatAppleOffered(appleAvailability);

    const { state, detail, lock } = useOnboardingFileState();
    const { totalBytes, missingBytes, hasEnoughSpace } = useAiDownloadPreflight(getEnabledAiSubsystems(getOnboardingAiSettings(model)));
    const formatGigabytes = useFormatGigabytes();
    const { completion } = useOnboardingNavigation();

    const finishWith = (settings: Parameters<typeof updateSettingsMutation>[0]) => {
        setIsSaving(true);
        appRuntime.runFork(
            logAndContinue(
                updateSettingsMutation({ ...settings, isAiWifiOnly: true }).pipe(
                    Effect.andThen(completion),
                    Effect.ensuring(Effect.sync(() => void setIsSaving(false)))
                )
            )
        );
    };

    const handleTurnOnPress = () => void finishWith(getOnboardingAiSettings(model));
    const handleNotNowPress = () =>
        void finishWith({
            isAiEnabled: false,
            isAiVoiceInputEnabled: false,
            isAiSuggestionsEnabled: false,
            isAiTranslationsEnabled: false,
            isAiChatEnabled: false
        });

    const totalSize = formatGigabytes(totalBytes);
    const missingSize = formatGigabytes(missingBytes);
    const downloadCaption = hasEnoughSpace
        ? t`${totalSize} GB download over Wi‑Fi. You can turn this on later in Settings.`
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
                    description={t`Runs on this phone. Nothing it reads is sent anywhere.`}
                />

                <GroupedListSection>
                    <GroupedListRow
                        left={<GroupedListIcon icon={UserIconNameEnum.Tags} />}
                        title={t`Sorts transactions into categories and suggests tags`}
                    />
                    <GroupedListRow left={<GroupedListIcon icon={UserIconNameEnum.Mic} />} title={t`Turns a voice note into an expense`} />
                    <GroupedListRow
                        left={<GroupedListIcon icon={UserIconNameEnum.MessageCircle} />}
                        title={t`Answers questions about your money (Ask Budgie)`}
                    />
                </GroupedListSection>

                {isAppleOffered ? (
                    <GroupedListSection title={t`Model`}>
                        <OnboardingAiModelRow
                            model={AiLanguageModelEnum.APPLE_FOUNDATION}
                            isSelected={model === AiLanguageModelEnum.APPLE_FOUNDATION}
                            onSelect={setPickedModel}
                        />
                        <OnboardingAiModelRow
                            model={AiLanguageModelEnum.QWEN_1_7B}
                            isSelected={model === AiLanguageModelEnum.QWEN_1_7B}
                            onSelect={setPickedModel}
                        />
                    </GroupedListSection>
                ) : null}
            </OnboardingStepScroll>
        </OnboardingStepLayout>
    );
};
