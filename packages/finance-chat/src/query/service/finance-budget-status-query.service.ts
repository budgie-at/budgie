import * as Context from 'effect/Context';

import type { FinanceBudgetStatusQueryInterface } from '../interface/finance-budget-status-query.interface';

export class FinanceBudgetStatusQuery extends Context.Service<FinanceBudgetStatusQuery, FinanceBudgetStatusQueryInterface>()(
    '@budgie/finance-chat/FinanceBudgetStatusQuery'
) {}
