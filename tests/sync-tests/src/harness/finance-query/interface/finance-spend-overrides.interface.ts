import type { ExternalSourceEnum, TransactionTypeEnum } from '@budgie/contracts';

export interface FinanceSpendOverridesInterface {
    readonly comment?: string;
    readonly categoryId?: number | null;
    readonly externalSource?: ExternalSourceEnum;
    readonly type?: TransactionTypeEnum.EXPENSE | TransactionTypeEnum.INCOME;
}
