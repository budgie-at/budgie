import type { TransactionFilterInterface } from '@budgie/contracts';

export interface FinanceSpendingFiltersInterface extends TransactionFilterInterface {
    readonly asOf?: Date;
}
