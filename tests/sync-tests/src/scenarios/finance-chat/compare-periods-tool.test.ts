import { ComparePeriodsTool } from '@budgie/finance-chat';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import {
    FINANCE_NOW,
    financeToolTestLayer,
    freezeDateClock,
    seedEuroHryvniaAccounts,
    seedFinanceSnapshotFixture,
    spend,
    toFieldRecord
} from '../../harness';

const toolLayer = financeToolTestLayer(ComparePeriodsTool.layer);

describe('COMPARE_PERIODS tool', () => {
    freezeDateClock(FINANCE_NOW);

    it.effect('cuts the previous period at the same day when the current one is not over', () =>
        Effect.gen(function* () {
            const tool = yield* ComparePeriodsTool;
            yield* seedFinanceSnapshotFixture();

            const result = yield* tool.run({ period: 'THIS_MONTH', previousPeriod: 'LAST_MONTH' });

            expect(toFieldRecord(result.summary)).toEqual({
                kind: 'expense',
                current: '€170.00',
                previous: '€200.00',
                change: '€30.00 less than previous',
                change_percent: '-15%'
            });
            expect(result.rows.map(toFieldRecord)).toEqual([
                { category: 'Food', change: '€70.00 less than previous' },
                { category: 'Transport', change: '€40.00 more than previous' }
            ]);
            expect(result.resolvedPeriod).toBe('2026-06-01..2026-06-15 vs 2026-05-01..2026-05-15');
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('matches elapsed days when the second named month is still in progress', () =>
        Effect.gen(function* () {
            const tool = yield* ComparePeriodsTool;
            yield* seedFinanceSnapshotFixture();

            const result = yield* tool.run({
                period: { from: '2026-05-01', to: '2026-05-31' },
                previousPeriod: { from: '2026-06-01', to: '2026-06-30' }
            });

            expect(toFieldRecord(result.summary)).toMatchObject({
                current: '€200.00',
                previous: '€170.00',
                change: '€30.00 more than previous',
                change_percent: '+18%'
            });
            expect(result.rows.map(toFieldRecord)).toEqual([
                { category: 'Food', change: '€70.00 more than previous' },
                { category: 'Transport', change: '€40.00 less than previous' }
            ]);
            expect(result.resolvedPeriod).toBe('2026-05-01..2026-05-15 vs 2026-06-01..2026-06-15');
            expect(result.periods.map(({ to }) => to?.getDate())).toEqual([15, 15]);
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('keeps the full requested month and seven-day window in either order', () =>
        Effect.gen(function* () {
            const tool = yield* ComparePeriodsTool;
            yield* seedFinanceSnapshotFixture();

            const rolling = { period: 'LAST_N_DAYS', days: 7 } as const;
            const first = yield* tool.run({ period: 'LAST_MONTH', previousPeriod: rolling });
            const second = yield* tool.run({ period: rolling, previousPeriod: 'LAST_MONTH' });

            expect(first.resolvedPeriod).toBe('2026-05-01..2026-05-31 vs 2026-06-09..2026-06-15');
            expect(second.resolvedPeriod).toBe('2026-06-09..2026-06-15 vs 2026-05-01..2026-05-31');
            expect(toFieldRecord(first.summary)).toMatchObject({ current: '€260.00' });
            expect(toFieldRecord(second.summary)).toMatchObject({ previous: '€260.00' });
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('matches explicit calendar periods with their presets in either order', () =>
        Effect.gen(function* () {
            const tool = yield* ComparePeriodsTool;
            yield* seedFinanceSnapshotFixture();

            const year = yield* tool.run({ period: 'THIS_YEAR', previousPeriod: { from: '2025-01-01', to: '2025-12-31' } });
            const quarter = yield* tool.run({ period: { from: '2026-01-01', to: '2026-03-31' }, previousPeriod: 'THIS_QUARTER' });
            const week = yield* tool.run({ period: 'LAST_WEEK', previousPeriod: { from: '2026-06-15', to: '2026-06-21' } });

            expect(year.resolvedPeriod).toBe('2026-01-01..2026-06-15 vs 2025-01-01..2025-06-15');
            expect(quarter.resolvedPeriod).toBe('2026-01-01..2026-03-17 vs 2026-04-01..2026-06-15');
            expect(week.resolvedPeriod).toBe('2026-06-08..2026-06-08 vs 2026-06-15..2026-06-15');
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('leaves mixed units, partial dates and differently sized completed months intact', () =>
        Effect.gen(function* () {
            const tool = yield* ComparePeriodsTool;
            yield* seedFinanceSnapshotFixture();

            const mixed = yield* tool.run({ period: 'THIS_MONTH', previousPeriod: 'LAST_YEAR' });
            const partial = yield* tool.run({ period: { from: '2026-06-08', to: '2026-06-30' }, previousPeriod: 'LAST_MONTH' });
            const complete = yield* tool.run({ period: { from: '2026-02-01', to: '2026-02-28' }, previousPeriod: 'LAST_MONTH' });

            expect(mixed.resolvedPeriod).toBe('2026-06-01..2026-06-15 vs 2025-01-01..2025-12-31');
            expect(partial.resolvedPeriod).toBe('2026-06-08..2026-06-15 vs 2026-05-01..2026-05-31');
            expect(complete.resolvedPeriod).toBe('2026-02-01..2026-02-28 vs 2026-05-01..2026-05-31');
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('compares two complete periods and reports n/a when the previous one is empty', () =>
        Effect.gen(function* () {
            const tool = yield* ComparePeriodsTool;
            yield* seedFinanceSnapshotFixture();

            const result = yield* tool.run({ period: 'LAST_MONTH', previousPeriod: { from: '2026-04-01', to: '2026-04-30' } });

            expect(toFieldRecord(result.summary)).toEqual({
                kind: 'expense',
                current: '€260.00',
                previous: '€0.00',
                change: '€260.00 more than previous',
                change_percent: 'n/a'
            });
            expect(result.rows.map(toFieldRecord)[0]).toEqual({
                category: 'Food',
                change: '€200.00 more than previous'
            });
            expect(result.note).toBeNull();
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('compares one category and returns no movers', () =>
        Effect.gen(function* () {
            const tool = yield* ComparePeriodsTool;
            yield* seedFinanceSnapshotFixture();

            const result = yield* tool.run({ period: 'THIS_MONTH', previousPeriod: 'LAST_MONTH', filter: 'food' });

            expect(toFieldRecord(result.summary)).toMatchObject({
                current: '€130.00',
                previous: '€200.00',
                change: '€70.00 less than previous'
            });
            expect(result.rows).toEqual([]);
            expect(result.resolvedNames).toEqual(['Food']);
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('reports no match instead of comparing all spending when the filter names nothing', () =>
        Effect.gen(function* () {
            const tool = yield* ComparePeriodsTool;
            yield* seedFinanceSnapshotFixture();

            const result = yield* tool.run({ period: 'THIS_MONTH', previousPeriod: 'LAST_MONTH', filter: 'nonexistent' });

            expect(result.summary).toEqual([]);
            expect(result.rows).toEqual([]);
            expect(result.note).toBe('FILTER_NOT_FOUND');
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('compares income when the kind is income', () =>
        Effect.gen(function* () {
            const tool = yield* ComparePeriodsTool;
            yield* seedFinanceSnapshotFixture();

            const result = yield* tool.run({ period: 'THIS_MONTH', previousPeriod: 'LAST_MONTH', kind: 'INCOME' });

            expect(toFieldRecord(result.summary)).toEqual({
                kind: 'income',
                current: '€3,000.00',
                previous: '€3,000.00',
                change: 'same as previous',
                change_percent: '0%'
            });
            expect(result.rows).toEqual([]);
        }).pipe(Effect.provide(toolLayer))
    );
});

describe('COMPARE_PERIODS near a month end', () => {
    freezeDateClock(new Date(2026, 2, 30, 12));

    it.effect('caps March at February’s 28 days in both orders while March is still open', () =>
        Effect.gen(function* () {
            const tool = yield* ComparePeriodsTool;
            const { euroAccount } = yield* seedEuroHryvniaAccounts();
            yield* spend(euroAccount.id, 100, 'Included', new Date(2026, 2, 28, 12));
            yield* spend(euroAccount.id, 200, 'Outside the matched period', new Date(2026, 2, 29, 12));

            const forward = yield* tool.run({ period: 'THIS_MONTH', previousPeriod: 'LAST_MONTH' });
            const reverse = yield* tool.run({
                period: { from: '2026-02-01', to: '2026-02-28' },
                previousPeriod: { from: '2026-03-01', to: '2026-03-31' }
            });

            expect(forward.resolvedPeriod).toBe('2026-03-01..2026-03-28 vs 2026-02-01..2026-02-28');
            expect(reverse.resolvedPeriod).toBe('2026-02-01..2026-02-28 vs 2026-03-01..2026-03-28');
            expect(toFieldRecord(forward.summary)).toMatchObject({ current: '€100.00', previous: '€0.00' });
            expect(toFieldRecord(reverse.summary)).toMatchObject({ current: '€0.00', previous: '€100.00' });
        }).pipe(Effect.provide(toolLayer))
    );
});
