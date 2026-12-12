import { useLingui } from '@lingui/react/macro';
import { useRouter } from 'expo-router';

import { PillButton } from '../../../@generic/component/pill-button/pill-button';
import { OnboardingStepEnum } from '../../enum/onboarding-step.enum';
import { useOnboardingNavigation } from '../../hook/use-onboarding-navigation.hook';
import { OnboardingFooterAction } from '../onboarding-footer-action/onboarding-footer-action';
import { OnboardingWelcomeSelector } from '../onboarding-welcome/onboarding-welcome.selector';

export const OnboardingWelcomeActions = () => {
    const router = useRouter();
    const { goToStep } = useOnboardingNavigation();
    const onStart = () => void goToStep(OnboardingStepEnum.ACCOUNTS);
    const onRestore = () => void router.push('/onboarding/restore');
    const { t } = useLingui();

    return (
        <>
            <PillButton testID={OnboardingWelcomeSelector.StartButton} label={t`Get started`} onPress={onStart} />
            <OnboardingFooterAction testID={OnboardingWelcomeSelector.RestoreButton} label={t`Restore a backup`} onPress={onRestore} />
        </>
    );
};
