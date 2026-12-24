import * as Context from 'effect/Context';

import type { FinanceBalanceQueryInterface } from '../interface/finance-balance-query.interface';

export class FinanceBalanceQuery extends Context.Service<FinanceBalanceQuery, FinanceBalanceQueryInterface>()(
    '@budgie/finance-chat/FinanceBalanceQuery'
) {}
