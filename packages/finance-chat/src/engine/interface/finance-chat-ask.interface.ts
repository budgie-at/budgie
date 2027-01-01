import type { FinanceChatTurnInterface } from './finance-chat-turn.interface';
import type { LanguageEnum } from '@budgie/contracts';

export interface FinanceChatAskInterface {
    readonly history: readonly FinanceChatTurnInterface[];
    readonly question: string;
    readonly today: string;
    readonly baseCurrency: string;
    readonly baseCurrencySymbol?: string;
    readonly language?: LanguageEnum;
}
