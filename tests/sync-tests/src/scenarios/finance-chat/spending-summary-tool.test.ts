import { LanguageEnum, SettingsEntityTable } from '@budgie/contracts';
import { SpendingSummaryTool } from '@budgie/finance-chat';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { FINANCE_NOW, financeToolTestLayer, freezeDateClock, juneAt, seed, seedFinanceSnapshotFixture, spend, testDb, toFieldRecord } from '../../harness';

const toolLayer = financeToolTestLayer(SpendingSummaryTool.layer);

describe('SPENDING_SUMMARY tool', () => {
    freezeDateClock(FINANCE_NOW);

    it.effect('groups this month expenses by category, largest first, and reports no amount when the filter names nothing', () =>
        Effect.gen(function* () {
            const tool = yield* SpendingSummaryTool;
            yield* seedFinanceSnapshotFixture();

            const result = yield* tool.run({ period: 'THIS_MONTH' });
            const unmatched = yield* tool.run({ period: 'THIS_MONTH', filter: 'biggest expenses' });

            expect(toFieldRecord(result.summary)).toEqual({ kind: 'expense', total: '€170.00', top_category_share: '76%' });
            expect(result.rows.map(toFieldRecord)).toEqual([
                { name: 'Food', amount: '€130.00', count: '2' },
                { name: 'Transport', amount: '€40.00', count: '1' }
            ]);
            expect(result).toMatchObject({ resolvedPeriod: '2026-06-01..2026-06-30', resolvedNames: [], note: null });
            expect(unmatched).toMatchObject({ rows: [], resolvedNames: [], resolvedPeriod: '2026-06-01..2026-06-30' });
            expect(unmatched.summary).toEqual([]);
            expect(unmatched.note).toBe('FILTER_NOT_FOUND');
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('uses the same localized label for a missing category in the answer and chart', () =>
        Effect.gen(function* () {
            const tool = yield* SpendingSummaryTool;
            const { euroAccount } = yield* seedFinanceSnapshotFixture();

            yield* testDb.update(SettingsEntityTable).set({ language: LanguageEnum.DE });
            yield* spend(euroAccount.id, 1000000, 'Misc', juneAt(9));

            const result = yield* tool.run({ period: 'THIS_MONTH' });

            expect(result.topCategoryShare).toBeCloseTo(1000000 / 1000170, 7);
            expect(toFieldRecord(result.summary)['top_category_share']).toBe('>99.9%');
            expect(toFieldRecord(result.rows[0])['name']).toBe('Ohne Kategorie');
            expect(result.visual).toMatchObject({
                rows: [{ title: 'Ohne Kategorie' }, { title: 'Food' }, { title: 'Transport' }]
            });
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('switches to income and labels uncategorized groups', () =>
        Effect.gen(function* () {
            const tool = yield* SpendingSummaryTool;
            yield* seedFinanceSnapshotFixture();

            const result = yield* tool.run({ period: 'THIS_MONTH', kind: 'INCOME' });
            const unmatched = yield* tool.run({ period: 'THIS_MONTH', kind: 'INCOME', filter: 'biggest expenses' });

            expect(toFieldRecord(result.summary)).toEqual({ kind: 'income', total: '€3,000.00' });
            expect(unmatched.summary).toEqual([]);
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

    it.effect('filters merchant groups by part of the shop name, also when no category, tag or account has it', () =>
        Effect.gen(function* () {
            const tool = yield* SpendingSummaryTool;
            yield* seedFinanceSnapshotFixture();

            const result = yield* tool.run({ period: 'THIS_MONTH', groupBy: 'MERCHANT', filter: 'silpo' });
            const byCategory = yield* tool.run({ period: 'THIS_MONTH', filter: 'silpo' });

            expect(toFieldRecord(result.summary)['total']).toBe('€120.00');
            expect(result.rows.map(toFieldRecord)).toEqual([{ name: 'Silpo', amount: '€120.00', count: '1' }]);
            expect(result.resolvedNames).toEqual(['Silpo']);
            expect(byCategory).toEqual(result);
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('reports the sum of multiple matching merchants without repeating their names in the source', () =>
        Effect.gen(function* () {
            const tool = yield* SpendingSummaryTool;
            const { euroAccount } = yield* seedFinanceSnapshotFixture();

            yield* spend(euroAccount.id, 30, 'Silpo Express', juneAt(14));

            const result = yield* tool.run({ period: 'THIS_MONTH', filter: 'silpo' });

            expect(result.resolvedNames).toEqual([]);
            expect(toFieldRecord(result.summary)).toMatchObject({ group_by: 'MERCHANT', total: '€150.00' });
            expect(result.rows.map(row => toFieldRecord(row)['name'])).toEqual(['Silpo', 'Silpo Express']);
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
