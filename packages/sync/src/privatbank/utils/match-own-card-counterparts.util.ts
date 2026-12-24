import { isDefined } from '@rnw-community/shared';

import type { UnpairedOwnCardCounterpartOptionInterface } from '../interface/unpaired-own-card-counterpart-option.interface';

export const matchOwnCardCounterparts = (
    transactionIds: readonly number[],
    options: readonly UnpairedOwnCardCounterpartOptionInterface[]
): Map<number, number> => {
    const exactOptions = options.filter(option => option.isExactAmount === 1);
    const exactPairs = new Set(exactOptions.map(option => `${option.transactionId}:${option.supersededTransactionId}`));
    const holdersByCounterpart = new Map<number, number>();
    const counterpartsByHolder = new Map<number, number>();

    const hold = (transactionId: number, counterpartId: number) => {
        holdersByCounterpart.set(counterpartId, transactionId);
        counterpartsByHolder.set(transactionId, counterpartId);
    };

    const isMovable = (holder: number, reacher: number, counterpartId: number, isExactHolderMovable: boolean) =>
        isExactHolderMovable || !exactPairs.has(`${holder}:${counterpartId}`) || exactPairs.has(`${reacher}:${counterpartId}`);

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

    const augment = (
        transactionId: number,
        optionsByTransaction: Map<number, UnpairedOwnCardCounterpartOptionInterface[]>,
        isExactHolderMovable: boolean
    ): boolean => {
        const reachedFrom = new Map<number, number>();
        const queue = [transactionId];

        for (const current of queue) {
            for (const { supersededTransactionId: counterpartId } of (optionsByTransaction.get(current) ?? []).filter(
                option => !reachedFrom.has(option.supersededTransactionId)
            )) {
                const holder = holdersByCounterpart.get(counterpartId);

                reachedFrom.set(counterpartId, current);

                if (!isDefined(holder)) {
                    flipPath(reachedFrom, counterpartId);

                    return true;
                }

                if (isMovable(holder, current, counterpartId, isExactHolderMovable)) {
                    queue.push(holder);
                }
            }
        }

        return false;
    };

    const matchOptions = (matchedOptions: readonly UnpairedOwnCardCounterpartOptionInterface[], isExactHolderMovable: boolean) => {
        const optionsByTransaction = new Map<number, UnpairedOwnCardCounterpartOptionInterface[]>();

        for (const option of matchedOptions) {
            optionsByTransaction.set(option.transactionId, [...(optionsByTransaction.get(option.transactionId) ?? []), option]);

            if (!counterpartsByHolder.has(option.transactionId) && !holdersByCounterpart.has(option.supersededTransactionId)) {
                hold(option.transactionId, option.supersededTransactionId);
            }
        }

        for (const transactionId of transactionIds) {
            if (!counterpartsByHolder.has(transactionId)) {
                augment(transactionId, optionsByTransaction, isExactHolderMovable);
            }
        }

        return optionsByTransaction;
    };

    matchOptions(exactOptions, true);

    const allOptionsByTransaction = matchOptions(options, false);

    for (const transactionId of transactionIds) {
        if (!counterpartsByHolder.has(transactionId)) {
            augment(transactionId, allOptionsByTransaction, true);
        }
    }

    return counterpartsByHolder;
};
