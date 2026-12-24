import { Redirect } from 'expo-router';

import { isDefined } from '@rnw-community/shared';

import { HomePageContent } from '../../account/component/home-page-content/home-page-content';
import { useIsOnboardingPending } from '../../onboarding/hook/use-is-onboarding-active.hook';
import { useOnboardingRedirect } from '../../onboarding/hook/use-onboarding-redirect.hook';

export default function HomePage() {
    const onboardingHref = useOnboardingRedirect();
    const isOnboardingPending = useIsOnboardingPending();

    if (isDefined(onboardingHref)) {
        return <Redirect href={onboardingHref} />;
    }

    if (isOnboardingPending) {
        return null;
    }

    return <HomePageContent />;
}
