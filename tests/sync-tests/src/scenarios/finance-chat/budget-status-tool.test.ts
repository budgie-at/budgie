import { InstrumentTypeEnum, RecurringCadenceUnitEnum, RecurringSeriesKindEnum, convertToMicroUnits } from '@budgie/contracts';
import { BudgetStatusTool } from '@budgie/finance-chat';
import { RecurringService } from '@budgie/recurring';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import {
    createFinanceBudget,
    FINANCE_NOW,
    financeToolTestLayer,
    freezeDateClock,
    seed,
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
            expect(summary['verdict']).toBe('within limit so far, too early to project');
            expect(result.resolvedPeriod).toBe('2026-06-01..2026-06-30');
            expect(result.resolvedNames).toEqual(['Test budget']);
            expect(result.rows.map(toFieldRecord)).toMatchObject([{ category: 'Food', limit: '€400.00', spent: '€130.00', left: '€270.00' }]);
            expect(result.visual).toMatchObject({
                rows: [
                    { title: 'Test budget', amount: 170_000_000, limit: 1_000_000_000 },
                    { title: 'Food', amount: 130_000_000, limit: 400_000_000 }
                ]
            });
            expect(result.note).toBeNull();
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('isolates a named category and withholds main totals when a budget or category is missing', () =>
        Effect.gen(function* () {
            const tool = yield* BudgetStatusTool;
            yield* seedFinanceSnapshotFixture();

            const found = yield* tool.run({ budget: 'test' });
            const missing = yield* tool.run({ budget: 'monthly' });
            const category = yield* tool.run({ budget: 'food' });

            expect(found.resolvedNames).toEqual(['Test budget']);
            expect(found.note).toBeNull();
            expect(missing.summary).toEqual([]);
            expect(missing.visual).toBeNull();
            expect(toFieldRecord(category.summary)).toMatchObject({ category: 'Food', left: '€270.00', limit: '€400.00' });
            expect(category.visual).toMatchObject({ rows: [{ title: 'Food' }] });
            expect(category.note).toBeNull();
            expect(missing.note).toBe('BUDGET_OR_CATEGORY_NOT_FOUND');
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

    it.effect('withholds projections affected by an unpriced bill and keeps unrelated category limits', () =>
        Effect.gen(function* () {
            const tool = yield* BudgetStatusTool;
            const recurringService = yield* RecurringService;
            const { transport } = yield* seedFinanceSnapshotFixture();
            const foreign = yield* seed.instrument({ code: 'XFX', name: 'Unquoted currency', type: InstrumentTypeEnum.FIAT });

            yield* recurringService.createManual({
                kind: RecurringSeriesKindEnum.EXPENSE,
                title: 'Travel pass',
                amount: convertToMicroUnits(500),
                categoryId: transport.id,
                instrumentId: foreign.id,
                cadenceUnit: RecurringCadenceUnitEnum.MONTH,
                cadenceInterval: 1,
                anchorDate: new Date(2026, 4, 21)
            });

            const result = yield* tool.run({});
            const food = yield* tool.run({ budget: 'Food' });

            expect(result).toMatchObject({ note: 'CANNOT_CALCULATE_WITH_MISSING_EXCHANGE_RATES', summary: [], rows: [], visual: null });
            expect(toFieldRecord(food.summary)).toMatchObject({ category: 'Food', left: '€270.00' });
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
