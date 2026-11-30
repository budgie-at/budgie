export interface FinanceChatProfileInterface {
    readonly contextTokens: number;
    readonly historyTokens: number;
    readonly historyMaxTurns: number;
    readonly toolResultTokens: number;
    readonly toolResultMaxRows: number;
    readonly answerReserveTokens: number;
}
