import { SpendingSummaryTool } from '@budgie/finance-chat';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { FINANCE_NOW, financeToolTestLayer, freezeDateClock, seed, seedFinanceSnapshotFixture, spend, toFieldRecord } from '../../harness';

const toolLayer = financeToolTestLayer(SpendingSummaryTool.layer);

describe('SPENDING_SUMMARY tool', () => {
    freezeDateClock(FINANCE_NOW);

    it.effect('groups this month expenses by category, largest first, and reports no amount when the filter names nothing', () =>
        Effect.gen(function* () {
            const tool = yield* SpendingSummaryTool;
            yield* seedFinanceSnapshotFixture();

            const result = yield* tool.run({ period: 'THIS_MONTH' });
            const unmatched = yield* tool.run({ period: 'THIS_MONTH', filter: 'biggest expenses' });

            expect(toFieldRecord(result.summary)).toEqual({ kind: 'expense', total: '€170.00' });
            expect(result.rows.map(toFieldRecord)).toEqual([
                { name: 'Food', amount: '€130.00', count: '2' },
                { name: 'Transport', amount: '€40.00', count: '1' }
            ]);
            expect(result).toMatchObject({ resolvedPeriod: '2026-06-01..2026-06-30', resolvedNames: [], note: null });
            expect(unmatched).toMatchObject({ rows: [], resolvedNames: [], resolvedPeriod: '2026-06-01..2026-06-30' });
            expect(toFieldRecord(unmatched.summary)).toEqual({ filter: 'no match for "biggest expenses"' });
            expect(unmatched.note).toBe('FILTER_NOT_FOUND');
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('switches to income and labels uncategorized groups', () =>
        Effect.gen(function* () {
            const tool = yield* SpendingSummaryTool;
            yield* seedFinanceSnapshotFixture();

            const result = yield* tool.run({ period: 'THIS_MONTH', kind: 'INCOME' });
            const unmatched = yield* tool.run({ period: 'THIS_MONTH', kind: 'INCOME', filter: 'biggest expenses' });

            expect(toFieldRecord(result.summary)).toEqual({ kind: 'income', total: '€3,000.00' });
            expect(toFieldRecord(unmatched.summary)).toEqual({ filter: 'no match for "biggest expenses"' });
            expect(unmatched.rows).toEqual([]);
            expect(result.rows.map(toFieldRecord)).toEqual([{ name: 'Uncategorized', amount: '€3,000.00', count: '1' }]);
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('narrows to a category by name and reports the resolved name', () =>
        Effect.gen(function* () {
            const tool = yield* SpendingSummaryTool;
            yield* seedFinanceSnapshotFixture();

            const result = yield* tool.run({ period: 'THIS_MONTH', filter: 'food' });

            expect(toFieldRecord(result.summary)['total']).toBe('€130.00');
            expect(result.rows.map(toFieldRecord)).toEqual([{ name: 'Food', amount: '€130.00', count: '2' }]);
            expect(result.resolvedNames).toEqual(['Food']);
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('returns candidates when several names match', () =>
        Effect.gen(function* () {
            const tool = yield* SpendingSummaryTool;
            yield* seedFinanceSnapshotFixture();
            yield* seed.category('Food delivery');

            const ambiguous = yield* tool.run({ period: 'THIS_MONTH', filter: 'foo' });

            expect(ambiguous.summary).toEqual([]);
            expect(ambiguous.rows.map(toFieldRecord)).toEqual(
                expect.arrayContaining([{ candidate: 'Food (category)' }, { candidate: 'Food delivery (category)' }])
            );
            expect(ambiguous.resolvedPeriod).toBe('2026-06-01..2026-06-30');
            expect(ambiguous.note).toBe('AMBIGUOUS_FILTER_ASK_USER');
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('offers only the three most used of four matching categories, most used first', () =>
        Effect.gen(function* () {
            const tool = yield* SpendingSummaryTool;
            const { euroAccount } = yield* seedFinanceSnapshotFixture();
            yield* seed.category('Food delivery');
            const court = yield* seed.category('Food court');
            const truck = yield* seed.category('Food truck');
            for (const categoryId of [court.id, court.id, court.id, court.id, truck.id, truck.id, truck.id, truck.id, truck.id]) {
                yield* spend(euroAccount.id, 1, 'Snack', FINANCE_NOW, { categoryId });
            }

            const ambiguous = yield* tool.run({ period: 'THIS_MONTH', filter: 'foo' });

            expect(ambiguous.rows.map(toFieldRecord)).toEqual([
                { candidate: 'Food truck (category)' },
                { candidate: 'Food court (category)' },
                { candidate: 'Food (category)' }
            ]);
            expect(ambiguous.note).toBe('AMBIGUOUS_FILTER_ASK_USER');
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('filters merchant groups by part of the shop name, also when no category, tag or account has it', () =>
        Effect.gen(function* () {
            const tool = yield* SpendingSummaryTool;
            yield* seedFinanceSnapshotFixture();

            const result = yield* tool.run({ period: 'THIS_MONTH', groupBy: 'MERCHANT', filter: 'silpo' });
            const byCategory = yield* tool.run({ period: 'THIS_MONTH', filter: 'silpo' });

            expect(toFieldRecord(result.summary)['total']).toBe('€120.00');
            expect(result.rows.map(toFieldRecord)).toEqual([{ name: 'Silpo', amount: '€120.00', count: '1' }]);
            expect(result.resolvedNames).toEqual(['silpo']);
            expect(byCategory).toEqual(result);
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('says so when the period has no transactions and ignores unknown arguments', () =>
        Effect.gen(function* () {
            const tool = yield* SpendingSummaryTool;

            yield* seedFinanceSnapshotFixture();

            const empty = yield* tool.run({ period: 'LAST_YEAR' });
            const expected = yield* tool.run({ period: 'THIS_MONTH' });
            const withExcessProperty = yield* tool.run({ period: 'THIS_MONTH', currency: 'USD' });

            expect(empty.rows).toEqual([]);
            expect(empty.note).toBe('NO_MATCHING_TRANSACTIONS');
            expect(toFieldRecord(empty.summary)['total']).toBe('€0.00');
            expect(withExcessProperty).toEqual(expected);
        }).pipe(Effect.provide(toolLayer))
    );
});
