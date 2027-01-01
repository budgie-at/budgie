import { FinanceChatVisualKindEnum, SpendingSummaryTool, SpendingTrendTool } from '@budgie/finance-chat';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { FINANCE_NOW, financeToolTestLayer, freezeDateClock, juneAt, seedEuroHryvniaAccounts, seedFinanceSnapshotFixture, spend, toFieldRecord } from '../../harness';

const toolLayer = financeToolTestLayer(Layer.merge(SpendingTrendTool.layer, SpendingSummaryTool.layer));

describe('SPENDING_TREND tool', () => {
    freezeDateClock(FINANCE_NOW);

    it.effect('matches Statistics through month end and computes average and peak from completed months only', () =>
        Effect.gen(function* () {
            const tool = yield* SpendingTrendTool;
            const summary = yield* SpendingSummaryTool;
            const { euroAccount, food } = yield* seedFinanceSnapshotFixture();

            yield* spend(euroAccount.id, 100, 'Later this month', juneAt(29), { categoryId: food.id });
            yield* spend(euroAccount.id, 1000, 'Next month', new Date(2026, 6, 1, 12), { categoryId: food.id });

            const result = yield* tool.run({});
            const categories = yield* summary.run({ period: 'THIS_MONTH' });

            expect(result.resolvedPeriod).toBe('2026-05-01..2026-06-30');
            expect(toFieldRecord(categories.summary)).toMatchObject({ total: '€270.00', top_category_share: '85%' });
            expect(toFieldRecord(categories.rows[0])).toMatchObject({ name: 'Food', amount: '€230.00' });

            expect(toFieldRecord(result.summary)).toEqual({
                full_months: '1',
                average_spent_per_month: '€260.00',
                peak_month: '2026-05',
                peak_spent: '€260.00',
                average_income_per_month: '€3,000.00',
                average_left_over_per_month: '€2,740.00',
                left_over_share: '91% of income'
            });
            expect(result.rows.map(toFieldRecord)).toEqual([
                { month: '2026-06', spent: '€270.00', income: '€3,000.00', left_over: '€2,730.00' },
                { month: '2026-05', spent: '€260.00', income: '€3,000.00', left_over: '€2,740.00' }
            ]);
            expect(result.visual).toEqual({
                kind: FinanceChatVisualKindEnum.MONTHS,
                symbol: '€',
                showIncome: true,
                average: 260_000_000,
                months: [
                    { month: '2026-05', expense: 260_000_000, income: 3_000_000_000 },
                    { month: '2026-06', expense: 270_000_000, income: 3_000_000_000 }
                ]
            });
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('omits peak and average when all entries belong to this month', () =>
        Effect.gen(function* () {
            const tool = yield* SpendingTrendTool;
            const { euroAccount } = yield* seedEuroHryvniaAccounts();

            yield* spend(euroAccount.id, 100, 'Later this month', juneAt(29));

            const result = yield* tool.run({});

            expect(result.summary).toEqual([]);
            expect(result.visual).toBeNull();
            expect(result.rows.map(toFieldRecord)).toMatchObject([{ month: '2026-06', spent: '€100.00' }]);
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('keeps zero months after the ledger starts even before the first matching category payment', () =>
        Effect.gen(function* () {
            const tool = yield* SpendingTrendTool;
            const { euroAccount, food } = yield* seedFinanceSnapshotFixture();

            yield* spend(euroAccount.id, 150, 'Other', new Date(2026, 2, 10, 12), { categoryId: food.id });

            const result = yield* tool.run({ filter: 'transport' });

            expect(result.resolvedPeriod).toBe('2026-03-01..2026-06-30');
            expect(result.periods).toEqual([{ from: new Date(2026, 2, 1), to: new Date(2026, 5, 30, 23, 59, 59, 999) }]);
            expect(result.rows.map(toFieldRecord)).toEqual([
                { month: '2026-06', spent: '€40.00' },
                { month: '2026-05', spent: '€60.00' },
                { month: '2026-04', spent: '€0.00' },
                { month: '2026-03', spent: '€0.00' }
            ]);
            expect(toFieldRecord(result.summary)).toMatchObject({ full_months: '3', average_spent_per_month: '€20.00' });
            expect(result.visual).toMatchObject({ showIncome: false, average: 20_000_000 });
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('follows one category without income', () =>
        Effect.gen(function* () {
            const tool = yield* SpendingTrendTool;
            yield* seedFinanceSnapshotFixture();

            const result = yield* tool.run({ filter: 'transport' });

            expect(result.resolvedNames).toEqual(['Transport']);
            expect(result.rows.map(toFieldRecord)).toEqual([
                { month: '2026-06', spent: '€40.00' },
                { month: '2026-05', spent: '€60.00' }
            ]);
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('says there is no data on an empty database', () =>
        Effect.gen(function* () {
            const tool = yield* SpendingTrendTool;

            const result = yield* tool.run({});

            expect(result.rows).toEqual([]);
            expect(result.visual).toBeNull();
            expect(result.note).toBe('NO_MATCHING_TRANSACTIONS');
        }).pipe(Effect.provide(toolLayer))
    );
});
