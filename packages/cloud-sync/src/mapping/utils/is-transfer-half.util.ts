import { TransactionTypeEnum } from '@budgie/contracts';

import { isDefined } from '@rnw-community/shared';

export const isTransferHalf = (type: unknown, fromAccountId: unknown, toAccountId: unknown): boolean =>
    type === TransactionTypeEnum.TRANSFER && isDefined(fromAccountId) !== isDefined(toAccountId);
