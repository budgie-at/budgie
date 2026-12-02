import type { BudgetPeriodWindowInterface, BudgetProjectionInterface } from '@budgie/budget';
import type { BudgetEntityInterface } from '@budgie/contracts';

export interface BudgetStatusInterface {
    readonly budget: BudgetEntityInterface;
    readonly window: BudgetPeriodWindowInterface;
    readonly symbol: string;
    readonly projection: BudgetProjectionInterface;
}
