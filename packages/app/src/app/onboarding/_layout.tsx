import { Redirect, Stack, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';

import { ScreenLayout } from '../../@generic/component/screen-layout/screen-layout';
import { DEFAULT_STACK_OPTIONS } from '../../@generic/constant/default-stack-options.constant';
import { OnboardingDraftContext } from '../../onboarding/context/onboarding-draft.context';
import { useInitialOnboardingDraft } from '../../onboarding/hook/use-initial-onboarding-draft.hook';
import { useSetting } from '../../settings/hook/use-setting.hook';

import type { OnboardingAccountOptionInterface } from '../../onboarding/interface/onboarding-account-option.interface';

const SEALED_SCREEN_OPTIONS = { gestureEnabled: false };

export default function OnboardingLayout() {
    const isOnboardingCompleted = useSetting('isOnboardingCompleted');
    const [isCompletedOnMount] = useState(isOnboardingCompleted);
    const [pin, setPin] = useState<string | null>(null);
    const [submitted, setAccountDraft] = useState<readonly OnboardingAccountOptionInterface[] | null>(null);
    const { restoredDraft, isLoading } = useInitialOnboardingDraft();
    const accountDraft = submitted ?? restoredDraft;
    const router = useRouter();

    const draftContextValue = { pin, setPin, accountDraft, setAccountDraft };

    useEffect(() => {
        if (isOnboardingCompleted && !isCompletedOnMount) {
            router.replace('/');
        }
    }, [isOnboardingCompleted, isCompletedOnMount, router]);

    if (isCompletedOnMount) {
        return <Redirect href="/" />;
    }

    if (isLoading) {
        return null;
    }

    return (
        <OnboardingDraftContext.Provider value={draftContextValue}>
            <Stack screenOptions={DEFAULT_STACK_OPTIONS} screenLayout={ScreenLayout}>
                <Stack.Screen name="index" />
                <Stack.Screen name="key" />
                <Stack.Screen name="restore" />
                <Stack.Screen name="pin" />
                <Stack.Screen name="seal" />
                <Stack.Screen name="provision" options={SEALED_SCREEN_OPTIONS} />
                <Stack.Screen name="sealed" options={SEALED_SCREEN_OPTIONS} />
                <Stack.Screen name="phone-lock" />
                <Stack.Screen name="accounts" />
                <Stack.Screen name="balances" />
                <Stack.Screen name="ai" />
                <Stack.Screen name="icloud" />
            </Stack>
        </OnboardingDraftContext.Provider>
    );
}
