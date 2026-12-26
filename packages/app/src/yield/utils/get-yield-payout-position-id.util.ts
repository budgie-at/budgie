import { getYieldPayoutAccount } from './get-yield-payout-account.util';

import type { TransactionWithRelationsEntityInterface } from '@budgie/contracts';

export const getYieldPayoutPositionId = (transaction: TransactionWithRelationsEntityInterface): number | null =>
    transaction.yieldSourceAccountId ?? getYieldPayoutAccount(transaction)?.id ?? null;
