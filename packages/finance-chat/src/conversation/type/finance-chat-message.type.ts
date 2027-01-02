import type { FinanceChatSourceInterface } from '../../engine/interface/finance-chat-source.interface';
import type { FinanceChatTurnInterface } from '../../engine/interface/finance-chat-turn.interface';
import type { FinanceChatFailureEnum } from '../enum/finance-chat-failure.enum';
import type { FinanceChatMessageKindEnum } from '../enum/finance-chat-message-kind.enum';
import type { AiLanguageModelEnum } from '@budgie/contracts';

export type FinanceChatMessage =
    | { readonly kind: FinanceChatMessageKindEnum.USER; readonly id: string; readonly text: string }
    | {
          readonly kind: FinanceChatMessageKindEnum.ASSISTANT;
          readonly id: string;
          readonly text: string;
          readonly sources: readonly FinanceChatSourceInterface[];
          readonly tableSnapshot?: FinanceChatTurnInterface['tableSnapshot'];
          readonly isPartial: boolean;
      }
    | { readonly kind: FinanceChatMessageKindEnum.FALLBACK; readonly id: string }
    | { readonly kind: FinanceChatMessageKindEnum.MODEL_SWITCH; readonly id: string; readonly model: AiLanguageModelEnum }
    | {
          readonly kind: FinanceChatMessageKindEnum.UNSUPPORTED_LANGUAGE;
          readonly id: string;
          readonly question: string;
      }
    | {
          readonly kind: FinanceChatMessageKindEnum.ERROR;
          readonly id: string;
          readonly failure: FinanceChatFailureEnum;
          readonly question: string;
          readonly model: AiLanguageModelEnum;
      };
