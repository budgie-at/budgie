import type { CategoryEntityInterface } from '@budgie/contracts';

export interface CategoryStatInterface {
    readonly amount: number;
    readonly hasDebtPayments: boolean;
    readonly category: CategoryEntityInterface | null;
}
