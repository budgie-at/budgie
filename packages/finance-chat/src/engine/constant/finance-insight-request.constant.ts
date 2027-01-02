import * as Context from 'effect/Context';

import type { FinanceInsightRequestType } from '../interface/finance-insight-request.type';

export const FinanceInsightRequest = Context.Reference<FinanceInsightRequestType | null>('@budgie/finance-chat/FinanceInsightRequest', {
    defaultValue: () => null
});
