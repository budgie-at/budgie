import type { FinanceChatMessageKindEnum } from '../enum/finance-chat-message-kind.enum';
import type { FinanceChatMessage } from './finance-chat-message.type';
import type { FinanceChatToolEnum } from '@budgie/ai';

export type FinanceChatListItem =
    | FinanceChatMessage
    | { readonly kind: FinanceChatMessageKindEnum.TOOL_PROGRESS; readonly id: string; readonly tool: FinanceChatToolEnum }
    | { readonly kind: FinanceChatMessageKindEnum.STREAMING; readonly id: string };
