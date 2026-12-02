export const OnboardingAiSelector = {
    DownloadButton: 'OnboardingAi.DownloadButton',
    LaterButton: 'OnboardingAi.LaterButton',
    NoThanksButton: 'OnboardingAi.NoThanksButton',
    ModelRow: (model: string) => `OnboardingAi.ModelRow.${model}`
} as const;
