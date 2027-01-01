import type { FinanceGroupByEnum } from '../../tool/enum/finance-group-by.enum';
import type { SpendingKindEnum } from '@budgie/contracts';

export interface FinanceSpendingScopeInterface {
    readonly monthStart: string;
    readonly kind: SpendingKindEnum;
    readonly groupBy: FinanceGroupByEnum;
    readonly filter: string | null;
    readonly categoryId: number | null;
    readonly tagId: number | null;
    readonly accountId: number | null;
}
