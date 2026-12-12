export const OnboardingBalancesSelector = {
    ImportToggle: 'OnboardingBalances.ImportToggle',
    MonobankOption: 'OnboardingBalances.MonobankOption',
    EuBanksOption: 'OnboardingBalances.EuBanksOption',
    StatementOption: 'OnboardingBalances.StatementOption',
    SaveButton: 'OnboardingBalances.SaveButton',
    KeyboardSaveButton: 'OnboardingBalances.KeyboardSaveButton',
    BankAccount: (accountId: number): string => `OnboardingBalances.BankAccount.${accountId}`
} as const;
