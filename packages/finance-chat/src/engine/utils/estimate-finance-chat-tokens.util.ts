import { FINANCE_CHAT_CHARACTERS_PER_TOKEN } from '../constant/finance-chat-limit.constant';

export const estimateFinanceChatTokens = (text: string): number => Math.ceil(text.length / FINANCE_CHAT_CHARACTERS_PER_TOKEN);
