import type { FinanceChatRoleEnum } from '../enum/finance-chat-role.enum';

export interface FinanceChatHistoryMessageInterface {
    readonly role: FinanceChatRoleEnum;
    readonly content: string;
}
