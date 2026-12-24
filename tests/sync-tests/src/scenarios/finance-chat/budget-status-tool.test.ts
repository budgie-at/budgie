import { BudgetStatusTool } from '@budgie/finance-chat';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import {
    createFinanceBudget,
    FINANCE_NOW,
    financeToolTestLayer,
    freezeDateClock,
    seedEuroHryvniaAccounts,
    seedFinanceSnapshotFixture,
    toFieldRecord
} from '../../harness';

const toolLayer = financeToolTestLayer(BudgetStatusTool.layer);

describe('BUDGET_STATUS tool', () => {
    freezeDateClock(FINANCE_NOW);

    it.effect('shows the main budget in its own currency for the current window', () =>
        Effect.gen(function* () {
            const tool = yield* BudgetStatusTool;
            yield* seedFinanceSnapshotFixture();

            const result = yield* tool.run({});

            const summary = toFieldRecord(result.summary);

            expect(summary).toMatchObject({
                budget: 'Test budget',
                limit: '€1,000.00',
                spent: '€170.00',
                can_spend_per_day: '€51.13'
            });
            expect(summary).not.toHaveProperty('pace');
            expect(result.resolvedPeriod).toBe('2026-06-01..2026-06-30');
            expect(result.resolvedNames).toEqual(['Test budget']);
            expect(result.rows).toEqual([]);
            expect(result.note).toBeNull();
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('finds a budget by part of its name and shows the main budget when no name matches', () =>
        Effect.gen(function* () {
            const tool = yield* BudgetStatusTool;
            yield* seedFinanceSnapshotFixture();

            const found = yield* tool.run({ budget: 'test' });
            const missing = yield* tool.run({ budget: 'monthly' });

            expect(found.resolvedNames).toEqual(['Test budget']);
            expect(found.note).toBeNull();
            expect(toFieldRecord(missing.summary)).toMatchObject({ budget: 'Test budget', limit: '€1,000.00' });
            expect(missing.note).toBe('BUDGET_NAME_NOT_FOUND_SHOWING_MAIN');
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('lists candidates when several budgets match the name and prefers an exact name', () =>
        Effect.gen(function* () {
            const tool = yield* BudgetStatusTool;
            const { euro } = yield* seedEuroHryvniaAccounts();

            yield* createFinanceBudget(euro.id, { name: 'Trip' });
            yield* createFinanceBudget(euro.id, { name: 'Trip extras' });

            const ambiguous = yield* tool.run({ budget: 'tri' });
            const exact = yield* tool.run({ budget: 'trip' });

            expect(ambiguous.rows.map(toFieldRecord)).toEqual(
                expect.arrayContaining([{ candidate: 'Trip' }, { candidate: 'Trip extras' }])
            );
            expect(exact.resolvedNames).toEqual(['Trip']);
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('says there is no budget when none exists', () =>
        Effect.gen(function* () {
            const tool = yield* BudgetStatusTool;

            const result = yield* tool.run({});

            expect(result.summary).toEqual([]);
            expect(result.note).toBe('NO_BUDGET_CONFIGURED');
        }).pipe(Effect.provide(toolLayer))
    );
});
