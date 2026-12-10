import { beforeEach, describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import { vi } from 'vitest';

const queryGateState = vi.hoisted(() => ({
    runwaySeriesCalls: 0,
    runwayDriverCalls: 0,
    debtProgressCalls: 0
}));

vi.mock('react', () => ({
    useState: <T>(initial: T) => [initial, vi.fn()]
}));

vi.mock('../src/@generic/hook/use-today.hook', () => ({
    useToday: () => new Date(2026, 5, 15)
}));

vi.mock('../src/@generic/runtime/app.runtime', async () => {
    const { createTestAtomRuntime } = await import('./fixture/create-test-atom-runtime');

    return createTestAtomRuntime(({ Contracts, Effect: EffectModule, Layer: LayerModule }) =>
        LayerModule.mergeAll(
            LayerModule.mock(Contracts.SettingsRepository)({
                find: EffectModule.succeed(Contracts.DEFAULT_SETTINGS),
                findDefaultInstrument: EffectModule.succeed(null)
            }),
            LayerModule.mock(Contracts.StatisticsRepository)({
                getRunwaySeriesQuery: () =>
                    EffectModule.sync(() => {
                        queryGateState.runwaySeriesCalls += 1;

                        return [
                            { month: '2026-03', income: 500_000_000, expense: 300_000_000 },
                            { month: '2026-04', income: 500_000_000, expense: 300_000_000 },
                            { month: '2026-05', income: 500_000_000, expense: 300_000_000 }
                        ];
                    }),
                getRunwayDriverSeriesQuery: () =>
                    EffectModule.sync(() => {
                        queryGateState.runwayDriverCalls += 1;

                        return [];
                    })
            }),
            LayerModule.mock(Contracts.AccountBalanceRepository)({
                getDebtAccountProgressByAccountId: () =>
                    EffectModule.sync(() => {
                        queryGateState.debtProgressCalls += 1;

                        return [
                            {
                                outstandingAmount: 400_000_000,
                                overpaidAmount: 0,
                                paidAmount: 600_000_000,
                                percentage: 60,
                                totalAmount: 1_000_000_000
                            }
                        ];
                    })
            })
        )
    );
});

import { appAtomRegistry } from '../src/@generic/constant/app-atom-registry.constant';

vi.mock('@effect/atom-react/Hooks', () => ({
    useAtomValue: <A, B = A>(atom: Parameters<typeof appAtomRegistry.get<A>>[0], selector?: (value: A) => B) => {
        const value = appAtomRegistry.get(atom);

        return selector ? selector(value) : value;
    }
}));

vi.mock('../src/@generic/hook/use-live-atom-value.hook', () => ({
    useLiveAtomValue: <A>(atom: Parameters<typeof appAtomRegistry.get<A>>[0]) => appAtomRegistry.get(atom)
}));

import { useDebtAccountProgressSummaryQuery } from '../src/account/query/use-debt-account-progress-summary.query';
import { useRunwaySummaryQuery } from '../src/runway/query/use-runway.query';

describe('query gating hooks', () => {
    beforeEach(() => {
        queryGateState.runwaySeriesCalls = 0;
        queryGateState.runwayDriverCalls = 0;
        queryGateState.debtProgressCalls = 0;
    });

    it.effect('useRunwaySummaryQuery skips queries when disabled and never queries drivers when enabled', () =>
        Effect.sync(() => {
            const disabledComputation = useRunwaySummaryQuery(1_000_000_000, 250_000_000, false);

            expect(disabledComputation.monthsUsed).toBe(0);
            expect(queryGateState.runwaySeriesCalls).toBe(0);
            expect(queryGateState.runwayDriverCalls).toBe(0);

            const enabledComputation = useRunwaySummaryQuery(1_000_000_000, 250_000_000, true);

            expect(enabledComputation.monthsUsed).toBe(3);
            expect(enabledComputation.isPositive).toBe(true);
            expect(enabledComputation.net).toBe(200_000_000);
            expect(enabledComputation.liquid).toBe(1_000_000_000);
            expect(queryGateState.runwaySeriesCalls).toBe(1);
            expect(queryGateState.runwayDriverCalls).toBe(0);
        })
    );

    it.effect('useDebtAccountProgressSummaryQuery skips querying non-debt accounts and queries when enabled', () =>
        Effect.sync(() => {
            const disabledSummary = useDebtAccountProgressSummaryQuery(42, false);

            expect(disabledSummary).toBeNull();
            expect(queryGateState.debtProgressCalls).toBe(0);

            const enabledSummary = useDebtAccountProgressSummaryQuery(42, true);

            expect(enabledSummary).toEqual({
                outstandingAmount: 400,
                overpaidAmount: 0,
                paidAmount: 600,
                percentage: 60,
                totalAmount: 1000
            });
            expect(queryGateState.debtProgressCalls).toBe(1);
        })
    );
});
