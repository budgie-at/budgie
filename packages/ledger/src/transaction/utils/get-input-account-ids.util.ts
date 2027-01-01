import { isDefined } from '@rnw-community/shared';

import type { TransactionCreateInputInterface } from '@budgie/contracts';

export const getInputAccountIds = (inputs: readonly Pick<TransactionCreateInputInterface, 'entries' | 'debtAccountId'>[]): number[] => [
    ...new Set(inputs.flatMap(input => [...input.entries.map(entry => entry.accountId), input.debtAccountId].filter(isDefined)))
];
