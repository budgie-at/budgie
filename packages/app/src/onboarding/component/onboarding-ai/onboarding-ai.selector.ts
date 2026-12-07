export const OnboardingAiSelector = {
    TurnOnButton: 'OnboardingAi.TurnOnButton',
    NoThanksButton: 'OnboardingAi.NoThanksButton',
    ModelRow: (model: string) => `OnboardingAi.ModelRow.${model}`
} as const;
