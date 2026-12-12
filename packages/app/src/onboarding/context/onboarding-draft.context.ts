import { createContext, use } from 'react';

import { emptyFn } from '@rnw-community/shared';

import type { OnboardingDraftContextInterface } from '../interface/onboarding-draft-context.interface';

export const OnboardingDraftContext = createContext<OnboardingDraftContextInterface>({
    pin: null,
    setPin: emptyFn,
    accountDraft: null,
    setAccountDraft: emptyFn
});

export const useOnboardingDraftContext = () => use(OnboardingDraftContext);
