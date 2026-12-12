export const OnboardingWelcomeSelector = {
    Root: 'OnboardingWelcome.Root',
    RestoreButton: 'OnboardingWelcome.RestoreButton',
    Page: (index: number): string => `OnboardingWelcome.Page.${index}`,
    StartButton: 'OnboardingWelcome.StartButton'
} as const;
