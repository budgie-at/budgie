import type { FinanceChatSourceInterface } from '../../engine/interface/finance-chat-source.interface';
import type { FinanceChatFailureEnum } from '../enum/finance-chat-failure.enum';
import type { FinanceChatMessageKindEnum } from '../enum/finance-chat-message-kind.enum';
import type { AiLanguageModelEnum, ThemeUndoInterface } from '@budgie/contracts';

export type FinanceChatMessage =
    | { readonly kind: FinanceChatMessageKindEnum.USER; readonly id: string; readonly text: string }
    | {
          readonly kind: FinanceChatMessageKindEnum.ASSISTANT;
          readonly id: string;
          readonly text: string;
          readonly sources: readonly FinanceChatSourceInterface[];
          readonly isPartial: boolean;
          readonly themeUndo?: ThemeUndoInterface;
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
