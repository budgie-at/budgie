import type { OnboardingAccountOptionInterface } from './onboarding-account-option.interface';

export interface OnboardingDraftContextInterface {
    readonly accountDraft: readonly OnboardingAccountOptionInterface[] | null;
    readonly setAccountDraft: (accounts: readonly OnboardingAccountOptionInterface[]) => void;
    readonly pin: string | null;
    readonly setPin: (pin: string | null) => void;
}
