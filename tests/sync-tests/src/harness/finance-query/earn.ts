import { TransactionTypeEnum } from '@budgie/contracts';

import { spend } from './spend';

export const earn = (accountId: number, amount: number, title: string, operatedAt: Date) =>
    spend(accountId, amount, title, operatedAt, { type: TransactionTypeEnum.INCOME });
