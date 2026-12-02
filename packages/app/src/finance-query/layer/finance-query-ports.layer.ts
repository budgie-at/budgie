import { FinanceBalanceQuery, FinanceBudgetStatusQuery, FinanceRecurringQuery, FinanceSpendingQuery } from '@budgie/finance-chat';
import * as Layer from 'effect/Layer';

import { BalanceQueryService } from '../service/balance-query.service';
import { BudgetStatusQueryService } from '../service/budget-status-query.service';
import { RecurringQueryService } from '../service/recurring-query.service';
import { SpendingQueryService } from '../service/spending-query.service';

export const financeQueryPortsLayer = Layer.mergeAll(
    Layer.effect(FinanceSpendingQuery, SpendingQueryService).pipe(Layer.provide(SpendingQueryService.layer)),
    Layer.effect(FinanceBudgetStatusQuery, BudgetStatusQueryService).pipe(Layer.provide(BudgetStatusQueryService.layer)),
    Layer.effect(FinanceBalanceQuery, BalanceQueryService).pipe(Layer.provide(BalanceQueryService.layer)),
    Layer.effect(FinanceRecurringQuery, RecurringQueryService).pipe(Layer.provide(RecurringQueryService.layer))
);
