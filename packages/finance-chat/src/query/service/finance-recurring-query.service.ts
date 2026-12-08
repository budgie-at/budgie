import * as Context from 'effect/Context';

import type { FinanceRecurringQueryInterface } from '../interface/finance-recurring-query.interface';

export class FinanceRecurringQuery extends Context.Service<FinanceRecurringQuery, FinanceRecurringQueryInterface>()(
    '@budgie/finance-chat/FinanceRecurringQuery'
) {}
