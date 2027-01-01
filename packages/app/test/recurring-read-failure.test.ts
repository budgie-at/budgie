import { vi } from 'bun:test';

import { beforeEach, describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

const readState = vi.hoisted(() => ({ isBroken: true }));

vi.mock('../src/@generic/runtime/app.runtime', async () => {
    const { createTestAtomRuntime } = await import('./fixture/create-test-atom-runtime');
    const Recurring = await import('@budgie/recurring');

    return createTestAtomRuntime(({ Effect: EffectModule, Layer: LayerModule }) => {
        const read = <A>(value: A) =>
            EffectModule.suspend(() => (readState.isBroken ? EffectModule.die('read failed') : EffectModule.succeed(value)));

        return LayerModule.mock(Recurring.RecurringService)({
            listSeries: () => read([]),
            calendar: () =>
                read({
                    entriesByDay: new Map(),
                    forecastedEntriesByDay: new Map(),
                    totalAmount: 0,
                    forecastedTotalAmount: 0,
                    committedMonthlyExpense: 0
                }),
            getSeriesDetail: (seriesId: number) =>
                seriesId === 404
                    ? EffectModule.fail(Recurring.RecurringSeriesNotFoundError.make({ seriesId }))
                    : EffectModule.die('read failed'),
            seriesForTransaction: () => read(null),
            fittingSeries: () => read([])
        });
    });
});

import { appAtomRegistry } from '../src/@generic/constant/app-atom-registry.constant';

import { readTestAtom } from './fixture/create-test-atom-runtime';

vi.mock('@effect/atom-react/Hooks', () => ({
    useAtomValue: readTestAtom,
    useAtomRefresh: (atom: Parameters<typeof appAtomRegistry.refresh>[0]) => () => {
        appAtomRegistry.refresh(atom);
    }
}));

vi.mock('../src/@generic/hook/use-today.hook', () => ({
    useToday: () => new Date(2026, 5, 15)
}));

vi.mock('../src/@generic/hook/use-live-atom-value.hook', () => ({ useLiveAtomValue: readTestAtom }));

import { useRecurringCalendar } from '../src/recurring/hook/use-recurring-calendar.hook';
import { useRecurringFittingSeries } from '../src/recurring/hook/use-recurring-fitting-series.hook';
import { useRecurringSeriesDetail } from '../src/recurring/hook/use-recurring-series-detail.hook';
import { useRecurringSeriesForTransaction } from '../src/recurring/hook/use-recurring-series-for-transaction.hook';
import { useRecurringSeriesList } from '../src/recurring/hook/use-recurring-series-list.hook';

describe('recurring read failures', () => {
    beforeEach(() => {
        readState.isBroken = true;
    });

    it.effect('reports a failed list, calendar and fitting read and reads again on retry', () =>
        Effect.sync(() => {
            const list = useRecurringSeriesList();
            const calendar = useRecurringCalendar(2026, 5);
            const fitting = useRecurringFittingSeries(1);

            expect([list.isFailed, calendar.isFailed, fitting.isFailed]).toEqual([true, true, true]);

            readState.isBroken = false;
            list.retry();
            calendar.retry();
            fitting.retry();

            expect(useRecurringSeriesList()).toMatchObject({ isFailed: false, series: [] });
            expect(useRecurringCalendar(2026, 5).data?.totalAmount).toBe(0);
            expect(useRecurringFittingSeries(1).isFailed).toBe(false);
        })
    );

    it.effect('tells a missing series apart from a failed detail read', () =>
        Effect.sync(() => {
            expect(useRecurringSeriesDetail(404)).toMatchObject({ isNotFound: true, isFailed: false });
            expect(useRecurringSeriesDetail(1)).toMatchObject({ isNotFound: false, isFailed: true });
        })
    );

    it.effect('does not present a failed linked series read as not linked', () =>
        Effect.sync(() => {
            expect(useRecurringSeriesForTransaction(1).isFailed).toBe(true);
        })
    );
});
