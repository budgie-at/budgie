import { isDefined } from '@rnw-community/shared';

import type { FinanceChatScope } from '../interface/finance-chat-scope.type';

export const pickFinanceChatScope = (source?: FinanceChatScope): FinanceChatScope => {
    if (isDefined(source?.insightScope)) {
        return { insightScope: source.insightScope };
    }

    return isDefined(source?.spendingScope) ? { spendingScope: source.spendingScope } : {};
};
