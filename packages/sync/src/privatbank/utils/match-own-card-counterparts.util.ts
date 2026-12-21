import { isDefined } from '@rnw-community/shared';

import type { UnpairedOwnCardCounterpartOptionInterface } from '../interface/unpaired-own-card-counterpart-option.interface';

export const matchOwnCardCounterparts = (
    transactionIds: readonly number[],
    options: readonly UnpairedOwnCardCounterpartOptionInterface[]
): Map<number, number> => {
    const counterpartsByTransaction = new Map<number, number[]>();
    const exactPairs = new Set(
        options.filter(option => option.isExactAmount === 1).map(option => `${option.transactionId}:${option.supersededTransactionId}`)
    );
    const holdersByCounterpart = new Map<number, number>();
    const counterpartsByHolder = new Map<number, number>();

    const hold = (transactionId: number, counterpartId: number) => {
        holdersByCounterpart.set(counterpartId, transactionId);
        counterpartsByHolder.set(transactionId, counterpartId);
    };

    const isMovable = (holder: number, isExactHolderMovable: boolean) =>
        isExactHolderMovable || !exactPairs.has(`${holder}:${counterpartsByHolder.get(holder)}`);

    const flipPath = (reachedFrom: Map<number, number>, freeCounterpartId: number) => {
        let freedCounterpart: number | null = freeCounterpartId;

        while (isDefined(freedCounterpart)) {
            const mover = reachedFrom.get(freedCounterpart);

            if (!isDefined(mover)) {
                return;
            }

            const previousCounterpart = counterpartsByHolder.get(mover) ?? null;

            hold(mover, freedCounterpart);
            freedCounterpart = previousCounterpart;
        }
    };

    const augment = (transactionId: number, isExactHolderMovable: boolean): boolean => {
        const reachedFrom = new Map<number, number>();
        const queue = [transactionId];

        for (const current of queue) {
            for (const counterpartId of (counterpartsByTransaction.get(current) ?? []).filter(
                counterpartId => !reachedFrom.has(counterpartId)
            )) {
                const holder = holdersByCounterpart.get(counterpartId);

                reachedFrom.set(counterpartId, current);

                if (!isDefined(holder)) {
                    flipPath(reachedFrom, counterpartId);

                    return true;
                }

                if (isMovable(holder, isExactHolderMovable)) {
                    queue.push(holder);
                }
            }
        }

        return false;
    };

    for (const option of options) {
        counterpartsByTransaction.set(option.transactionId, [
            ...(counterpartsByTransaction.get(option.transactionId) ?? []),
            option.supersededTransactionId
        ]);

        if (!counterpartsByHolder.has(option.transactionId) && !holdersByCounterpart.has(option.supersededTransactionId)) {
            hold(option.transactionId, option.supersededTransactionId);
        }
    }

    for (const transactionId of transactionIds) {
        if (!counterpartsByHolder.has(transactionId) && !augment(transactionId, false)) {
            augment(transactionId, true);
        }
    }

    return counterpartsByHolder;
};
