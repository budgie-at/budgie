import { convertToMicroUnits } from '@budgie/contracts';

import { seed } from '../seed/seed';

import { juneAt } from './june-at';

export const seedDirectTransfer = (sourceAccountId: number, targetAccountId: number, amount: number, title: string) =>
    seed.directTransfer({
        exchangeRate: 1,
        operatedAt: juneAt(10),
        sourceAccountId,
        sourceAmount: convertToMicroUnits(amount),
        sourceEntryExchangeRate: 1,
        targetAccountId,
        targetAmount: convertToMicroUnits(amount),
        title,
        toIban: null
    });
