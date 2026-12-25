import { vi } from 'bun:test';

import { applyExchangeRateConversion } from '@budgie/market';
import { describe, expect, it } from '@effect/vitest';
import * as AsyncResult from 'effect/reactivity/AsyncResult';

const readLiveAtom = vi.hoisted(() => vi.fn());

vi.mock('../src/@generic/hook/use-live-atom-value.hook', () => ({ useLiveAtomValue: readLiveAtom }));
vi.mock('../src/@generic/utils/database-query-family.util', () => ({
    databaseQueryFamily: () => (key: string) => key
}));

import { convertMicroUnitsWithRate, useConvertedAmount } from '../src/transaction/hook/use-converted-amount.hook';

describe('useConvertedAmount', () => {
    it('keys the rate atom by currency pair regardless of transaction amount', () => {
        readLiveAtom.mockReturnValue(AsyncResult.success(41.25));

        const first = useConvertedAmount(1, 2, 1_000_000);
        const second = useConvertedAmount(1, 2, 2_500_000);

        expect(readLiveAtom).toHaveBeenNthCalledWith(1, '1:2');
        expect(readLiveAtom).toHaveBeenNthCalledWith(2, '1:2');
        expect(first).toStrictEqual({ amount: 41_250_000, exchangeRate: 41.25 });
        expect(second).toStrictEqual({ amount: 103_125_000, exchangeRate: 41.25 });
    });

    it('returns null when rate is unavailable or atom has not resolved', () => {
        readLiveAtom.mockReturnValue(AsyncResult.initial());
        expect(useConvertedAmount(1, 2, 500_000)).toBeNull();

        readLiveAtom.mockReturnValue(AsyncResult.success(null));
        expect(useConvertedAmount(1, 1, 500_000)).toBeNull();
    });

    it('matches applyExchangeRateConversion rounding across positive, negative, zero, and fractional amounts', () => {
        const samples = [0, 1, -1, 123_456_789, -987_654_321];
        const rates = [0.024_390_243_9, 1, 41.237_5, 0.5];

        for (const rate of rates) {
            for (const amount of samples) {
                expect(convertMicroUnitsWithRate(amount, rate)).toStrictEqual(applyExchangeRateConversion(amount, rate));
            }
        }
    });
});
