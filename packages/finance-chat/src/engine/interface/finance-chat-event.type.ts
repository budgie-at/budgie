import type { FinanceChatEventEnum } from '../enum/finance-chat-event.enum';
import type { FinanceChatToolEnum } from '../enum/finance-chat-tool.enum';
import type { FinanceChatSourceInterface } from './finance-chat-source.interface';
import type { ThemeUndoInterface } from '@budgie/contracts';

export type FinanceChatEvent =
    | { readonly type: FinanceChatEventEnum.TEXT_SNAPSHOT; readonly text: string }
    | { readonly type: FinanceChatEventEnum.TOOL_STARTED; readonly tool: FinanceChatToolEnum }
    | {
          readonly type: FinanceChatEventEnum.ANSWER_DONE;
          readonly text: string;
          readonly sources: readonly FinanceChatSourceInterface[];
          readonly themeUndo?: ThemeUndoInterface;
      }
    | { readonly type: FinanceChatEventEnum.ANSWER_FALLBACK };
