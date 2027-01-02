import type { FinanceChatEventEnum } from '../enum/finance-chat-event.enum';
import type { FinanceChatToolEnum } from '../enum/finance-chat-tool.enum';
import type { FinanceInsightKindEnum } from '../enum/finance-insight-kind.enum';
import type { FinanceChatSourceInterface } from './finance-chat-source.interface';

export type FinanceChatEvent =
    | { readonly type: FinanceChatEventEnum.TEXT_SNAPSHOT; readonly text: string }
    | {
          readonly type: FinanceChatEventEnum.TOOL_STARTED;
          readonly tool: FinanceChatToolEnum;
          readonly insightKind?: FinanceInsightKindEnum;
      }
    | { readonly type: FinanceChatEventEnum.ANSWER_DONE; readonly text: string; readonly sources: readonly FinanceChatSourceInterface[] }
    | { readonly type: FinanceChatEventEnum.ANSWER_FALLBACK };
