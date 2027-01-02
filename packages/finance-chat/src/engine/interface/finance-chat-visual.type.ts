import type { FinanceChatVisualKindEnum } from '../enum/finance-chat-visual-kind.enum';
import type { FinanceChatSavingsPointInterface } from './finance-chat-savings-point.interface';
import type { FinanceChatVisualAmountInterface } from './finance-chat-visual-amount.interface';
import type { RunwaySeriesRowInterface } from '@budgie/contracts';

export type FinanceChatVisual =
    | {
          readonly kind: FinanceChatVisualKindEnum.SAVINGS;
          readonly symbol: string;
          readonly summary: string;
          readonly points: readonly FinanceChatSavingsPointInterface[];
      }
    | {
          readonly kind: FinanceChatVisualKindEnum.MONTHS;
          readonly symbol: string;
          readonly months: readonly RunwaySeriesRowInterface[];
          readonly average: number;
          readonly showIncome: boolean;
      }
    | {
          readonly kind: FinanceChatVisualKindEnum.AMOUNTS;
          readonly symbol: string;
          readonly currencyCode?: string;
          readonly tableSummary?: string;
          readonly other?: FinanceChatVisualAmountInterface;
          readonly total?: number;
          readonly rows: readonly FinanceChatVisualAmountInterface[];
      };
