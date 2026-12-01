import * as Context from 'effect/Context';

import type { FinanceSpendingQueryInterface } from '../interface/finance-spending-query.interface';

export class FinanceSpendingQuery extends Context.Service<FinanceSpendingQuery, FinanceSpendingQueryInterface>()(
    '@budgie/finance-chat/FinanceSpendingQuery'
) {}
