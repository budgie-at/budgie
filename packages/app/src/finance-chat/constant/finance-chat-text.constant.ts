import { FinanceChatFailureEnum, FinanceChatToolEnum } from '@budgie/finance-chat';
import { msg } from '@lingui/core/macro';

import type { MessageDescriptor } from '@lingui/core';

export const FINANCE_CHAT_TOOL_LABEL: Record<FinanceChatToolEnum, MessageDescriptor> = {
    [FinanceChatToolEnum.SPENDING_SUMMARY]: msg`Spending`,
    [FinanceChatToolEnum.COMPARE_PERIODS]: msg`Period comparison`,
    [FinanceChatToolEnum.FIND_TRANSACTIONS]: msg`Transactions`,
    [FinanceChatToolEnum.BUDGET_STATUS]: msg`Budgets`,
    [FinanceChatToolEnum.RECURRING_CHARGES]: msg`Recurring charges`,
    [FinanceChatToolEnum.ACCOUNT_BALANCES]: msg`Account balances`,
    [FinanceChatToolEnum.NET_WORTH_AND_RUNWAY]: msg`Net worth and runway`,
    [FinanceChatToolEnum.DESCRIBE_THEME]: msg`Theme`,
    [FinanceChatToolEnum.UPDATE_THEME]: msg`Theme change`
};

export const FINANCE_CHAT_TOOL_PROGRESS: Record<FinanceChatToolEnum, MessageDescriptor> = {
    [FinanceChatToolEnum.SPENDING_SUMMARY]: msg`Checking your spending…`,
    [FinanceChatToolEnum.COMPARE_PERIODS]: msg`Comparing periods…`,
    [FinanceChatToolEnum.FIND_TRANSACTIONS]: msg`Searching your transactions…`,
    [FinanceChatToolEnum.BUDGET_STATUS]: msg`Checking your budgets…`,
    [FinanceChatToolEnum.RECURRING_CHARGES]: msg`Looking at recurring charges…`,
    [FinanceChatToolEnum.ACCOUNT_BALANCES]: msg`Checking your balances…`,
    [FinanceChatToolEnum.NET_WORTH_AND_RUNWAY]: msg`Calculating your net worth…`,
    [FinanceChatToolEnum.DESCRIBE_THEME]: msg`Checking your theme…`,
    [FinanceChatToolEnum.UPDATE_THEME]: msg`Changing your theme…`
};

export const FINANCE_CHAT_FAILURE_MESSAGE: Record<FinanceChatFailureEnum, MessageDescriptor> = {
    [FinanceChatFailureEnum.MODEL_UNAVAILABLE]: msg`The chat model isn’t available right now.`,
    [FinanceChatFailureEnum.CONTEXT_EXCEEDED]: msg`This chat got too long. Start a new chat to keep asking.`,
    [FinanceChatFailureEnum.TIMEOUT]: msg`That took too long.`,
    [FinanceChatFailureEnum.GUARDRAIL]: msg`I can’t help with that one.`,
    [FinanceChatFailureEnum.DATABASE]: msg`I couldn’t read your data.`,
    [FinanceChatFailureEnum.INTERRUPTED]: msg`The answer was interrupted.`,
    [FinanceChatFailureEnum.STOPPED]: msg`You stopped this answer.`,
    [FinanceChatFailureEnum.UNKNOWN]: msg`Something went wrong.`
};

export const FINANCE_CHAT_FALLBACK_MESSAGE: MessageDescriptor = msg`I couldn’t work that out. Try asking another way, or pick a question below.`;

export const FINANCE_CHAT_UNSUPPORTED_LANGUAGE_MESSAGE: MessageDescriptor = msg`Apple Intelligence doesn’t support this language yet. Budgie Lite does.`;

export const FINANCE_CHAT_LITE_TIMEOUT_MESSAGE: MessageDescriptor = msg`Budgie Lite took too long to answer.`;

export const FINANCE_CHAT_THINKING_MESSAGE: MessageDescriptor = msg`Thinking…`;

export const FINANCE_CHAT_STILL_THINKING_MESSAGE: MessageDescriptor = msg`Still thinking…`;

export const FINANCE_CHAT_STILL_THINKING_LITE_MESSAGE: MessageDescriptor = msg`Still thinking… Budgie Lite can take a minute.`;

export const FINANCE_CHAT_RETRY_LABEL: MessageDescriptor = msg`Try again`;

export const FINANCE_CHAT_NEW_CHAT_LABEL: MessageDescriptor = msg`New chat`;

export const FINANCE_CHAT_UNDO_THEME_LABEL: MessageDescriptor = msg`Undo theme change`;

export const FINANCE_CHAT_SWITCH_TO_LITE_LABEL: MessageDescriptor = msg`Switch to Budgie Lite`;

export const getFinanceChatSwitchModelLabel = (otherModelName: string): MessageDescriptor => msg`Switch to ${otherModelName}`;

export const getFinanceChatModelSwitchMessage = (modelName: string): MessageDescriptor => msg`Now using ${modelName}`;

export const FINANCE_CHAT_SUGGESTIONS: readonly MessageDescriptor[] = [
    msg`What did I spend the most on this month?`,
    msg`Am I on budget?`,
    msg`What subscriptions do I pay for?`,
    msg`What is my net worth?`
];
