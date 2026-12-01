import type { FinanceChatEventEnum } from '../enum/finance-chat-event.enum';

export type FinanceChatModelEvent =
    | { readonly type: FinanceChatEventEnum.TEXT_SNAPSHOT; readonly text: string }
    | { readonly type: FinanceChatEventEnum.TOOL_STARTED; readonly tool: string }
    | { readonly type: FinanceChatEventEnum.ANSWER_DONE; readonly text: string };
