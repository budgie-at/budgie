import { TransactionEntryTypeEnum } from '@budgie/contracts';

import type { TransactionEntryCreateInputInterface } from '@budgie/contracts';

export const replaceTransferFee = (
    entries: readonly TransactionEntryCreateInputInterface[],
    index: number,
    accountId: number,
    result: readonly TransactionEntryCreateInputInterface[]
): TransactionEntryCreateInputInterface[] => [
    ...entries.slice(0, index),
    ...result.map(entry => ({ ...entry, accountId, type: TransactionEntryTypeEnum.FEE })),
    ...entries.slice(index + 1)
];
