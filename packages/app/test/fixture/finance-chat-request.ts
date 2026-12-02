import { FinanceChatRoleEnum, FinanceChatToolEnum } from '@budgie/finance-chat';

import type { FinanceChatProfileInterface, FinanceChatRequestInterface, FinanceChatToolSpecInterface } from '@budgie/finance-chat';

export const buildFinanceChatRequest = (
    profile: FinanceChatProfileInterface,
    parameters: FinanceChatToolSpecInterface['parameters']
): FinanceChatRequestInterface => ({
    instructions: 'You are a finance assistant.',
    history: [
        { role: FinanceChatRoleEnum.USER, content: 'first question' },
        { role: FinanceChatRoleEnum.ASSISTANT, content: 'first answer' }
    ],
    question: 'How much did I spend this month?',
    tools: [{ name: FinanceChatToolEnum.SPENDING_SUMMARY, description: 'Total spending for a period.', parameters }],
    profile
});
