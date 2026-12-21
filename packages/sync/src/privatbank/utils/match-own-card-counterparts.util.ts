import { isDefined } from '@rnw-community/shared';

import type { UnpairedOwnCardCounterpartOptionInterface } from '../interface/unpaired-own-card-counterpart-option.interface';

export const matchOwnCardCounterparts = (
    transactionIds: readonly number[],
    options: readonly UnpairedOwnCardCounterpartOptionInterface[]
): Map<number, number> => {
    const counterpartsByTransaction = new Map<number, number[]>();
    const holdersByCounterpart = new Map<number, number>();
    const matchedTransactions = new Set<number>();

    for (const option of options) {
        counterpartsByTransaction.set(option.transactionId, [
            ...(counterpartsByTransaction.get(option.transactionId) ?? []),
            option.supersededTransactionId
        ]);
    }

    const assign = (transactionId: number, visitedCounterparts: Set<number>): boolean =>
        (counterpartsByTransaction.get(transactionId) ?? []).some(counterpartId => {
            if (visitedCounterparts.has(counterpartId)) {
                return false;
            }

            visitedCounterparts.add(counterpartId);

            const holder = holdersByCounterpart.get(counterpartId);

            if (isDefined(holder) && !assign(holder, visitedCounterparts)) {
                return false;
            }

            holdersByCounterpart.set(counterpartId, transactionId);
            matchedTransactions.add(transactionId);

            return true;
        });

    for (const option of options) {
        if (!matchedTransactions.has(option.transactionId) && !holdersByCounterpart.has(option.supersededTransactionId)) {
            holdersByCounterpart.set(option.supersededTransactionId, option.transactionId);
            matchedTransactions.add(option.transactionId);
        }
    }

    for (const transactionId of transactionIds) {
        if (!matchedTransactions.has(transactionId)) {
            assign(transactionId, new Set());
        }
    }

    return new Map([...holdersByCounterpart].map(([counterpartId, transactionId]) => [transactionId, counterpartId]));
};
