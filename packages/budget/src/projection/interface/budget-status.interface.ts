import type { BudgetPeriodWindowInterface } from '../../period/interface/budget-period-window.interface';
import type { BudgetProjectionInterface } from './budget-projection.interface';
import type { BudgetEntityInterface } from '@budgie/contracts';

export interface BudgetStatusInterface {
    readonly budget: BudgetEntityInterface;
    readonly window: BudgetPeriodWindowInterface;
    readonly symbol: string;
    readonly projection: BudgetProjectionInterface;
}
