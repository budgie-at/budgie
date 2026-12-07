import { RecurringQueryService } from '@app/finance-query/service/recurring-query.service';
import { RecurringCadenceUnitEnum, RecurringSeriesKindEnum, convertToMicroUnits } from '@budgie/contracts';
import { RecurringService } from '@budgie/recurring';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { FINANCE_NOW, seedEuroHryvniaAccounts, TestLayer } from '../../harness';

import type { RecurringManualInputInterface } from '@budgie/recurring';

const createSeries = (
    overrides: Partial<RecurringManualInputInterface> & Pick<RecurringManualInputInterface, 'title' | 'instrumentId' | 'anchorDate'>
) =>
    Effect.flatMap(RecurringService, recurringService =>
        recurringService.createManual({
            kind: RecurringSeriesKindEnum.EXPENSE,
            amount: convertToMicroUnits(10),
            cadenceUnit: RecurringCadenceUnitEnum.MONTH,
            cadenceInterval: 1,
            ...overrides
        })
    );

describe('RecurringQueryService', () => {
    it.effect('returns no upcoming charges when nothing is recurring', () =>
        Effect.gen(function* () {
            const recurringQueryService = yield* RecurringQueryService;

            expect(yield* recurringQueryService.upcoming(FINANCE_NOW, 7)).toEqual([]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('includes today, excludes the day the window ends and sorts by date', () =>
        Effect.gen(function* () {
            const recurringQueryService = yield* RecurringQueryService;
            const { euro } = yield* seedEuroHryvniaAccounts();

            yield* createSeries({ title: 'Today', instrumentId: euro.id, anchorDate: new Date(2026, 4, 15) });
            yield* createSeries({ title: 'Later', instrumentId: euro.id, anchorDate: new Date(2026, 4, 20) });
            yield* createSeries({ title: 'Window end', instrumentId: euro.id, anchorDate: new Date(2026, 4, 22) });
            yield* createSeries({ title: 'Beyond', instrumentId: euro.id, anchorDate: new Date(2026, 4, 28) });

            const charges = yield* recurringQueryService.upcoming(FINANCE_NOW, 7);

            expect(charges.map(({ title }) => title)).toEqual(['Today', 'Later']);
            expect(charges.map(({ date }) => date.getDate())).toEqual([15, 20]);
            expect(charges.at(0)?.amount).toBe(convertToMicroUnits(10));
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('reads across a month boundary', () =>
        Effect.gen(function* () {
            const recurringQueryService = yield* RecurringQueryService;
            const { euro } = yield* seedEuroHryvniaAccounts();

            yield* createSeries({ title: 'Early month', instrumentId: euro.id, anchorDate: new Date(2026, 4, 2) });

            const charges = yield* recurringQueryService.upcoming(new Date(2026, 5, 28, 12), 7);

            expect(charges.map(({ title, date }) => ({ title, date: date.getDate(), month: date.getMonth() }))).toEqual([
                { title: 'Early month', date: 2, month: 6 }
            ]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('reads every month a window spans, not only the first and last', () =>
        Effect.gen(function* () {
            const recurringQueryService = yield* RecurringQueryService;
            const { euro } = yield* seedEuroHryvniaAccounts();

            yield* createSeries({ title: 'Monthly', instrumentId: euro.id, anchorDate: new Date(2026, 4, 20) });

            const charges = yield* recurringQueryService.upcoming(FINANCE_NOW, 90);

            expect(charges.map(({ date }) => date.getMonth())).toEqual([5, 6, 7]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('lists active expense series with the same monthly total the recurring screen shows', () =>
        Effect.gen(function* () {
            const recurringQueryService = yield* RecurringQueryService;
            const { euro } = yield* seedEuroHryvniaAccounts();

            yield* createSeries({
                title: 'NETFLIX',
                instrumentId: euro.id,
                anchorDate: new Date(2026, 4, 18),
                amount: convertToMicroUnits(12)
            });
            yield* createSeries({ title: 'Gym', instrumentId: euro.id, anchorDate: new Date(2026, 4, 3), amount: convertToMicroUnits(30) });
            yield* createSeries({
                title: 'ACME SALARY',
                instrumentId: euro.id,
                anchorDate: new Date(2026, 4, 1),
                amount: convertToMicroUnits(3000),
                kind: RecurringSeriesKindEnum.INCOME
            });

            const { charges, summary } = yield* recurringQueryService.charges(FINANCE_NOW);

            expect(charges.map(({ title }) => title).sort()).toEqual(['Gym', 'NETFLIX']);
            expect(summary.committedCount).toBe(2);
            expect(summary.committedMonthly).toBe(convertToMicroUnits(42));
            expect(summary.incomeMonthly).toBe(convertToMicroUnits(3000));
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('reports an empty summary when nothing is recurring', () =>
        Effect.gen(function* () {
            const recurringQueryService = yield* RecurringQueryService;

            const { charges, summary } = yield* recurringQueryService.charges(FINANCE_NOW);

            expect(charges).toEqual([]);
            expect(summary).toMatchObject({ committedMonthly: 0, committedCount: 0, incomeMonthly: 0, nextPayment: null });
        }).pipe(Effect.provide(TestLayer))
    );
});
