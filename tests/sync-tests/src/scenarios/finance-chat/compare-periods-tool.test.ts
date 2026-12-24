import { ComparePeriodsTool } from '@budgie/finance-chat';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { FINANCE_NOW, financeToolTestLayer, freezeDateClock, seedFinanceSnapshotFixture, toFieldRecord } from '../../harness';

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
                { category: 'Food', current: '€130.00', previous: '€200.00', change: '€70.00 less than previous' },
                { category: 'Transport', current: '€40.00', previous: '€0.00', change: '€40.00 more than previous' }
            ]);
            expect(result.resolvedPeriod).toBe('2026-06-01..2026-06-15 vs 2026-05-01..2026-05-15');
            expect(result.note).toBe('PREVIOUS_PERIOD_TRUNCATED_TO_MATCH_CURRENT');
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
                current: '€200.00',
                previous: '€0.00',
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

            expect(toFieldRecord(result.summary)).toEqual({ filter: 'no match for "nonexistent"' });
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
            expect(result.rows.map(toFieldRecord)).toEqual([
                { category: 'Uncategorized', current: '€3,000.00', previous: '€3,000.00', change: 'same as previous' }
            ]);
        }).pipe(Effect.provide(toolLayer))
    );
});
