export interface FinanceChatProfileInterface {
    readonly contextTokens: number;
    readonly historyTokens: number;
    readonly historyMaxTurns: number;
    readonly answerReserveTokens: number;
}
