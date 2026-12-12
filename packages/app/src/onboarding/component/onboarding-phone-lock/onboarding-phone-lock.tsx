import { UserIconNameEnum } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';

import { PillButton } from '../../../@generic/component/pill-button/pill-button';
import { OnboardingFileLockEnum } from '../../enum/onboarding-file-lock.enum';
import { OnboardingStepEnum } from '../../enum/onboarding-step.enum';
import { useOnboardingNavigation } from '../../hook/use-onboarding-navigation.hook';
import { OnboardingFooterAction } from '../onboarding-footer-action/onboarding-footer-action';
import { OnboardingReceiptSection } from '../onboarding-receipt-section/onboarding-receipt-section';
import { OnboardingStepIntro } from '../onboarding-step-intro/onboarding-step-intro';
import { OnboardingStepLayout } from '../onboarding-step-layout/onboarding-step-layout';
import { OnboardingStepScroll } from '../onboarding-step-scroll/onboarding-step-scroll';

import { OnboardingPhoneLockSelector } from './onboarding-phone-lock.selector';

export const OnboardingPhoneLock = () => {
    const { t } = useLingui();
    const { goToStep, replaceWithStep } = useOnboardingNavigation();

    const handleContinuePress = () => void goToStep(OnboardingStepEnum.ACCOUNTS);
    const handleMakePinPress = () => void replaceWithStep(OnboardingStepEnum.PIN);

    return (
        <OnboardingStepLayout
            step={OnboardingStepEnum.PHONE_LOCK}
            fileState={t`Phone lock`}
            fileLock={OnboardingFileLockEnum.PHONE}
            footer={
                <>
                    <PillButton
                        testID={OnboardingPhoneLockSelector.ContinueButton}
                        label={t`Continue with phone lock`}
                        onPress={handleContinuePress}
                    />
                    <OnboardingFooterAction
                        testID={OnboardingPhoneLockSelector.MakePinButton}
                        label={t`Create a Budgie PIN instead`}
                        onPress={handleMakePinPress}
                    />
                </>
            }
        >
            <OnboardingStepScroll>
                <OnboardingStepIntro
                    icon={UserIconNameEnum.Smartphone}
                    title={t`Use your phone’s lock?`}
                    description={t`Anyone who can unlock this phone can see your entries without a separate PIN.`}
                />

                <OnboardingReceiptSection footer={t`You can add a Budgie PIN in Settings at any time to encrypt your entries.`} />
            </OnboardingStepScroll>
        </OnboardingStepLayout>
    );
};
