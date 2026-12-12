import { useLingui } from '@lingui/react/macro';

import { PillButton } from '../../../@generic/component/pill-button/pill-button';
import { OnboardingStepEnum } from '../../enum/onboarding-step.enum';
import { useOnboardingFileState } from '../../hook/use-onboarding-file-state.hook';
import { useOnboardingNavigation } from '../../hook/use-onboarding-navigation.hook';
import { OnboardingFooterAction } from '../onboarding-footer-action/onboarding-footer-action';
import { OnboardingReceiptSection } from '../onboarding-receipt-section/onboarding-receipt-section';
import { OnboardingSealedBadge } from '../onboarding-sealed-badge/onboarding-sealed-badge';
import { OnboardingStepIntro } from '../onboarding-step-intro/onboarding-step-intro';
import { OnboardingStepLayout } from '../onboarding-step-layout/onboarding-step-layout';
import { OnboardingStepScroll } from '../onboarding-step-scroll/onboarding-step-scroll';

import { OnboardingReceiptSelector } from './onboarding-receipt.selector';

export const OnboardingReceipt = () => {
    const { t } = useLingui();
    const { goToStep, completeOnboarding } = useOnboardingNavigation();
    const { state, detail, lock } = useOnboardingFileState();

    const handleChooseAccountsPress = () => void goToStep(OnboardingStepEnum.ACCOUNTS);

    return (
        <OnboardingStepLayout
            step={OnboardingStepEnum.SEALED}
            fileState={state}
            fileDetail={detail}
            fileLock={lock}
            footer={
                <>
                    <PillButton
                        testID={OnboardingReceiptSelector.ChooseContentsButton}
                        label={t`Set up manual tracking`}
                        onPress={handleChooseAccountsPress}
                    />
                    <OnboardingFooterAction
                        testID={OnboardingReceiptSelector.GoToBudgieButton}
                        label={t`Skip setup for now`}
                        onPress={completeOnboarding}
                    />
                </>
            }
        >
            <OnboardingStepScroll>
                <OnboardingStepIntro
                    badge={<OnboardingSealedBadge />}
                    title={t`Your PIN is set`}
                    description={t`Your entries are encrypted. Next, choose what to track by hand.`}
                />

                <OnboardingReceiptSection />
            </OnboardingStepScroll>
        </OnboardingStepLayout>
    );
};
