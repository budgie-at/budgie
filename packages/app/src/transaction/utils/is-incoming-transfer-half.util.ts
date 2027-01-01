import { isDefined } from '@rnw-community/shared';

import { isOneSidedTransfer } from './is-one-sided-transfer.util';

import type { TransactionCreateInputInterface } from '@budgie/contracts';

export const isIncomingTransferHalf = (
    transaction: Partial<Pick<TransactionCreateInputInterface, 'type' | 'fromAccountId' | 'toAccountId'>>
): boolean => isOneSidedTransfer(transaction) && !isDefined(transaction.fromAccountId);
