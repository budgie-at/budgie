export const CreateTransactionMenuSelector = {
    Trigger: 'ActionButton',
    Close: 'ActionButton.Close',
    AiButton: 'ActionItem.AiButton',
    ChatButton: 'ActionItem.ChatButton',
    ChatVoiceButton: 'ActionItem.ChatVoiceButton',
    Expense: 'ActionItem.Expense',
    Income: 'ActionItem.Income',
    Transfer: 'ActionItem.Transfer',
    Recurring: 'ActionItem.Recurring',
    AddAccount: 'ActionItem.AddAccount',
    ScanReceipt: 'ActionItem.ScanReceipt',
    item: (index: number) => `ActionItem.${index}` as const
} as const;
