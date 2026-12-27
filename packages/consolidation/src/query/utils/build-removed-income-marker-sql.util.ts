export const buildRemovedIncomeMarkerSql = (amountSql: string): string => `'USER_REMOVED_INCOME:' || ${amountSql}`;
