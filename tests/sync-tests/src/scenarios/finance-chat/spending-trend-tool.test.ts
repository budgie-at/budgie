import { FinanceChatVisualKindEnum, SpendingTrendTool } from '@budgie/finance-chat';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { FINANCE_NOW, financeToolTestLayer, freezeDateClock, juneAt, seedFinanceSnapshotFixture, spend, toFieldRecord } from '../../harness';

const toolLayer = financeToolTestLayer(SpendingTrendTool.layer);

describe('SPENDING_TREND tool', () => {
    freezeDateClock(FINANCE_NOW);

    it.effect('lists the used months, averages only the full ones and hands the same months to the chart', () =>
        Effect.gen(function* () {
            const tool = yield* SpendingTrendTool;
            const { euroAccount } = yield* seedFinanceSnapshotFixture();

            yield* spend(euroAccount.id, 100, 'Future', juneAt(29));

            const result = yield* tool.run({});

            expect(toFieldRecord(result.summary)).toEqual({
                full_months: '1',
                average_spent_per_month: '€260.00',
                average_income_per_month: '€3,000.00',
                average_left_over_per_month: '€2,740.00',
                left_over_share: '91% of income'
            });
            expect(result.rows.map(toFieldRecord)).toEqual([
                { month: '2026-06 so far', spent: '€170.00', income: '€3,000.00', left_over: '€2,830.00' },
                { month: '2026-05', spent: '€260.00', income: '€3,000.00', left_over: '€2,740.00' }
            ]);
            expect(result.visual).toEqual({
                kind: FinanceChatVisualKindEnum.MONTHS,
                symbol: '€',
                average: 260_000_000,
                months: [
                    { month: '2026-05', expense: 260_000_000, income: 3_000_000_000 },
                    { month: '2026-06', expense: 170_000_000, income: 3_000_000_000 }
                ]
            });
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('follows one category without income', () =>
        Effect.gen(function* () {
            const tool = yield* SpendingTrendTool;
            yield* seedFinanceSnapshotFixture();

            const result = yield* tool.run({ filter: 'transport' });

            expect(result.resolvedNames).toEqual(['Transport']);
            expect(result.rows.map(toFieldRecord)).toEqual([
                { month: '2026-06 so far', spent: '€40.00' },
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
