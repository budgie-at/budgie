import type { FinanceChatProfileInterface } from '../interface/finance-chat-profile.interface';

export const APPLE_FOUNDATION_FINANCE_CHAT_PROFILE: FinanceChatProfileInterface = {
    contextTokens: 4096,
    systemPromptTokens: 400,
    toolSchemaTokens: 600,
    historyTokens: 900,
    historyMaxTurns: 3,
    toolResultTokens: 250,
    toolResultMaxRows: 5,
    answerReserveTokens: 400
};

export const QWEN_1_7B_FINANCE_CHAT_PROFILE: FinanceChatProfileInterface = {
    contextTokens: 4096,
    systemPromptTokens: 400,
    toolSchemaTokens: 600,
    historyTokens: 1100,
    historyMaxTurns: 4,
    toolResultTokens: 300,
    toolResultMaxRows: 6,
    answerReserveTokens: 400
};
