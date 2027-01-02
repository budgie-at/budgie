import type { FinanceInsightKindEnum } from '../enum/finance-insight-kind.enum';

export type FinanceInsightRequestType =
    | { readonly kind: FinanceInsightKindEnum.CUT; readonly today: string; readonly percent: number }
    | { readonly kind: FinanceInsightKindEnum.CHANGE | FinanceInsightKindEnum.NOTABLE | FinanceInsightKindEnum.HISTORY; readonly today: string };
