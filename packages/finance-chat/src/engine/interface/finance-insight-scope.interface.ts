import type { FinanceInsightKindEnum } from '../enum/finance-insight-kind.enum';

export interface FinanceInsightScopeInterface {
    readonly kind: FinanceInsightKindEnum;
    readonly today: string;
    readonly from: string;
    readonly to: string;
}
