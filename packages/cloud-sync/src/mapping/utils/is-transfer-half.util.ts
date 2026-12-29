import { TransactionTypeEnum } from '@budgie/contracts';

import { isDefined } from '@rnw-community/shared';

import type { SyncRowInputType } from '../type/sync-row-input.type';

export const isTransferHalf = (transaction: SyncRowInputType): boolean =>
    transaction['type'] === TransactionTypeEnum.TRANSFER &&
    isDefined(transaction['fromAccountId']) !== isDefined(transaction['toAccountId']);
