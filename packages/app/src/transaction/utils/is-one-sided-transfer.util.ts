import { TransactionTypeEnum } from '@budgie/contracts';

import { isDefined } from '@rnw-community/shared';

import type { TransactionCreateInputInterface } from '@budgie/contracts';

export const isOneSidedTransfer = ({
    type,
    fromAccountId,
    toAccountId
}: Partial<Pick<TransactionCreateInputInterface, 'type' | 'fromAccountId' | 'toAccountId'>>): boolean =>
    type === TransactionTypeEnum.TRANSFER && isDefined(fromAccountId) !== isDefined(toAccountId);
