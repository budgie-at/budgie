import type { FinanceChatProfileInterface } from '../interface/finance-chat-profile.interface';

export const APPLE_FOUNDATION_FINANCE_CHAT_PROFILE: FinanceChatProfileInterface = {
    contextTokens: 4096,
    historyTokens: 900,
    historyMaxTurns: 3,
    toolResultTokens: 250,
    toolResultMaxRows: 5,
    answerReserveTokens: 400
};

export const BUDGIE_LITE_FINANCE_CHAT_PROFILE: FinanceChatProfileInterface = {
    contextTokens: 4096,
    historyTokens: 1100,
    historyMaxTurns: 4,
    toolResultTokens: 300,
    toolResultMaxRows: 6,
    answerReserveTokens: 400
};
