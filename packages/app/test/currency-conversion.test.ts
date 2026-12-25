import { vi } from 'bun:test';

import { convertFromMicroUnits, convertToMicroUnits } from '@budgie/contracts';
import { beforeEach, describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { isStateUpdater } from '../src/@generic/type-guard/is-state-updater.type-guard';

import type { ManualConversionOverrideInterface } from '../src/transaction/interface/manual-conversion-override.interface';
import type { SetStateAction } from 'react';

interface CurrencyConversionTestState {
    manualOverride: ManualConversionOverrideInterface | null;
    readonly rateLookups: Map<string, number>;
    readonly rates: Map<string, number | null>;
}

const conversionState = vi.hoisted((): CurrencyConversionTestState => ({
    manualOverride: null,
    rateLookups: new Map(),
    rates: new Map()
}));

vi.mock('react', () => ({
    createContext: vi.fn(),
    use: vi.fn(),
    useState: (initial: ManualConversionOverrideInterface | null) => {
        const setState = (next: SetStateAction<ManualConversionOverrideInterface | null>) => {
            conversionState.manualOverride = isStateUpdater(next) ? next(conversionState.manualOverride) : next;
        };

        return [conversionState.manualOverride ?? initial, setState];
    }
}));

vi.mock('../src/@generic/runtime/app.runtime', async () => {
    const [{ createTestAtomRuntime }, { ExchangeRatesService }] = await Promise.all([
        import('./fixture/create-test-atom-runtime'),
        import('@budgie/market')
    ]);

    return createTestAtomRuntime(({ Effect: EffectModule, Layer: LayerModule }) =>
        LayerModule.mock(ExchangeRatesService)({
            findCurrentConversionRate: (fromInstrumentId: number, toInstrumentId: number) =>
                EffectModule.sync(() => {
                    const key = `${fromInstrumentId}:${toInstrumentId}`;
                    conversionState.rateLookups.set(key, (conversionState.rateLookups.get(key) ?? 0) + 1);

                    return conversionState.rates.get(key) ?? null;
                })
        })
    );
});

import { appAtomRegistry } from '../src/@generic/constant/app-atom-registry.constant';

vi.mock('@effect/atom-react/Hooks', () => ({
    useAtomValue: <A>(atom: Parameters<typeof appAtomRegistry.get<A>>[0]) => appAtomRegistry.get(atom)
}));

import { computeTransferDestinationAmount, useCurrencyConversion } from '../src/transaction/hook/use-currency-conversion.hook';

describe('useCurrencyConversion', () => {
    beforeEach(() => {
        conversionState.manualOverride = null;
        conversionState.rateLookups.clear();
        conversionState.rates.clear();
        conversionState.rates.set('2:1', 40);
        conversionState.rates.set('3:1', 50);
    });

    it.effect('loads the exchange rate once per pair and converts subsequent digit taps synchronously', () =>
        Effect.sync(() => {
            const firstDigit = useCurrencyConversion(1, 2, 1);
            const secondDigit = useCurrencyConversion(1, 2, 12);
            const thirdDigit = useCurrencyConversion(1, 2, 120);
            const fourthDigit = useCurrencyConversion(1, 2, 1200);

            expect(conversionState.rateLookups.get('2:1')).toBe(1);
            expect(firstDigit).toMatchObject({
                isCrossCurrency: true,
                isPending: false,
                exchangeRate: 40,
                destinationAmount: 0.025,
                isManualRate: false
            });
            expect(secondDigit.destinationAmount).toBe(0.3);
            expect(thirdDigit.destinationAmount).toBe(3);
            expect(fourthDigit.destinationAmount).toBe(30);
        })
    );

    it.effect('skips rate lookups for same-currency and zero-instrument pairs', () =>
        Effect.sync(() => {
            const sameCurrency = useCurrencyConversion(10, 10, 250);
            const missingSource = useCurrencyConversion(0, 11, 250);
            const missingDestination = useCurrencyConversion(11, 0, 250);

            expect(conversionState.rateLookups.size).toBe(0);
            expect(sameCurrency).toMatchObject({
                isCrossCurrency: false,
                isPending: false,
                destinationAmount: 250,
                exchangeRate: 1,
                isManualRate: false
            });
            expect(missingSource.isCrossCurrency).toBe(false);
            expect(missingDestination.isCrossCurrency).toBe(false);
        })
    );

    it.effect('falls back to a 1:1 rate when no exchange rate exists and caches the miss', () =>
        Effect.sync(() => {
            const first = useCurrencyConversion(20, 21, 75);
            const second = useCurrencyConversion(20, 21, 150);

            expect(conversionState.rateLookups.get('21:20')).toBe(1);
            expect(first).toMatchObject({
                isCrossCurrency: true,
                isPending: false,
                exchangeRate: 1,
                destinationAmount: 75,
                isManualRate: false
            });
            expect(second.destinationAmount).toBe(150);
        })
    );

    it.effect('queries each new pair once and reuses cached rates when switching back', () =>
        Effect.sync(() => {
            const eurResult = useCurrencyConversion(1, 3, 500);
            const usdResult = useCurrencyConversion(1, 2, 400);
            const backToEur = useCurrencyConversion(1, 3, 250);

            expect(eurResult.destinationAmount).toBe(10);
            expect(usdResult.destinationAmount).toBe(10);
            expect(backToEur.destinationAmount).toBe(5);
            expect(conversionState.rateLookups.get('3:1')).toBe(1);
        })
    );

    it.effect('preserves manual destination override for the active pair and clears it on pair change or reset', () =>
        Effect.sync(() => {
            const initial = useCurrencyConversion(1, 2, 100);
            initial.setManualDestinationAmount(100, 4);

            const exact = useCurrencyConversion(1, 2, 100);
            expect(exact).toMatchObject({
                isManualRate: true,
                isPending: false,
                exchangeRate: 25,
                destinationAmount: 4
            });

            const scaled = useCurrencyConversion(1, 2, 250);
            expect(scaled.destinationAmount).toBe(10);
            expect(scaled.isManualRate).toBe(true);

            const zeroed = useCurrencyConversion(1, 2, 0);
            expect(zeroed.destinationAmount).toBe(0);
            expect(zeroed.isManualRate).toBe(true);

            scaled.convert(250, 1, 3);
            const afterPairChange = useCurrencyConversion(1, 2, 100);
            expect(afterPairChange.isManualRate).toBe(false);
            expect(afterPairChange.destinationAmount).toBe(2.5);

            afterPairChange.setManualDestinationAmount(100, 4);
            afterPairChange.reset();
            const afterReset = useCurrencyConversion(1, 2, 100);
            expect(afterReset.isManualRate).toBe(false);
        })
    );

    it.effect('keeps zero-source manual override at zero destination amount', () =>
        Effect.sync(() => {
            const initial = useCurrencyConversion(1, 2, 0);
            initial.setManualDestinationAmount(0, 5);

            const afterClear = useCurrencyConversion(1, 2, 0);
            expect(afterClear.destinationAmount).toBe(0);
            expect(afterClear.isManualRate).toBe(true);
        })
    );

    it('computes microunit division rounding cleanly across edge cases', () => {
        expect(computeTransferDestinationAmount(0, 41.25)).toBe(0);
        expect(computeTransferDestinationAmount(-10, 41.25)).toBe(0);
        expect(computeTransferDestinationAmount(100, 0)).toBe(100);
        expect(computeTransferDestinationAmount(100, 41.25)).toBe(convertFromMicroUnits(Math.round(convertToMicroUnits(100) / 41.25)));
    });
});
