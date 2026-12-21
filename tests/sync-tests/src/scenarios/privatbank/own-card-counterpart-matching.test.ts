import { describe, expect, it } from '@effect/vitest';

import { matchOwnCardCounterparts } from '../../../../../packages/sync/src/privatbank/utils/match-own-card-counterparts.util';

const exact = (transactionId: number, supersededTransactionId: number) => ({ transactionId, supersededTransactionId, isExactAmount: 1 });
const feeBand = (transactionId: number, supersededTransactionId: number) => ({ transactionId, supersededTransactionId, isExactAmount: 0 });

describe('privatbank/own-card-counterpart-matching', () => {
    it('augments through a fee-band holder before moving an exact holder off its exact counterpart', () => {
        const options = [exact(1, 100), feeBand(2, 200), feeBand(3, 100), feeBand(3, 200), feeBand(1, 300), feeBand(2, 400)];

        expect(Object.fromEntries(matchOwnCardCounterparts([1, 2, 3], options))).toEqual({ 1: 100, 2: 400, 3: 200 });
    });

    it('moves an exact holder when that is the only way to pair one more income', () => {
        const options = [exact(1, 100), feeBand(2, 100), feeBand(1, 300)];

        expect(Object.fromEntries(matchOwnCardCounterparts([1, 2], options))).toEqual({ 1: 300, 2: 100 });
    });

    it('lets a later exact income take a counterpart before an earlier fee-band income pushes its exact holder off', () => {
        const options = [exact(2, 102), exact(4, 102), feeBand(1, 102), feeBand(2, 101), feeBand(3, 102)];

        expect(Object.fromEntries(matchOwnCardCounterparts([1, 2, 3, 4], options))).toEqual({ 2: 101, 4: 102 });
    });

    it('pairs as many incomes as possible with exact counterparts before fee-band ones', () => {
        const options = [exact(1, 104), exact(1, 105), exact(2, 104), feeBand(2, 101), feeBand(2, 102), feeBand(2, 106)];

        expect(Object.fromEntries(matchOwnCardCounterparts([1, 2], options))).toEqual({ 1: 105, 2: 104 });
    });

    it('pairs every income along an augmenting chain far longer than the call stack allows', () => {
        const size = 20_000;
        const options = [
            ...Array.from({ length: size }, (_, index) => feeBand(index, index)),
            ...Array.from({ length: size }, (_, index) => feeBand(index, index + 1)),
            feeBand(size, 0)
        ];

        expect(matchOwnCardCounterparts([...Array.from({ length: size }, (_, index) => index), size], options).size).toBe(size + 1);
    });
});
