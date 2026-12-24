import { createContext, use } from 'react';

import type { FinanceChatStylesInterface } from '../interface/finance-chat-styles.interface';

const DEFAULT_FINANCE_CHAT_STYLES: FinanceChatStylesInterface = {
    message: { assistant: {}, partial: {} },
    bubble: { container: {}, wrapper: {}, bottom: {} },
    systemMessageContainer: {}
};

export const FinanceChatStylesContext = createContext<FinanceChatStylesInterface>(DEFAULT_FINANCE_CHAT_STYLES);

export const useFinanceChatStyles = () => use(FinanceChatStylesContext);
